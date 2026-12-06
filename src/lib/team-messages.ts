import "server-only";
import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { DEPARTMENTS, teamMessages } from "@/db/schema";
import { readConfig } from "./config";
import { logActivity } from "./agent-feed";

export const PROJECT_MANAGER = "Project manager";
export const RECIPIENTS = [PROJECT_MANAGER, ...DEPARTMENTS] as const;

export function isRecipient(v: string): boolean {
  return (RECIPIENTS as readonly string[]).includes(v);
}

export function claudeLinked(): boolean {
  const c = readConfig();
  return Boolean(c.claudeFireUrl && c.claudeFireToken);
}

const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/;

export function validFireUrl(url: string): boolean {
  return FIRE_URL.test(url);
}

type FireResult = { ok: true; sessionUrl?: string } | { ok: false; error: string };

/** POST one message to the Claude scheduled task's fire URL. Starts a turn in Claude's project session. */
export async function fireClaude(text: string): Promise<FireResult> {
  const cfg = readConfig();
  if (!cfg.claudeFireUrl || !cfg.claudeFireToken) return { ok: false, error: "Claude isn't linked yet. Add the link in Settings." };
  try {
    const res = await fetch(cfg.claudeFireUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.claudeFireToken}`,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: text.slice(0, 60_000) }),
      signal: AbortSignal.timeout(30_000),
    });
    const body = (await res.json().catch(() => ({}))) as { claude_code_session_url?: string; error?: { message?: string } };
    if (!res.ok) {
      const why =
        res.status === 401
          ? "Claude didn't accept the token. Paste a fresh one in Settings."
          : res.status === 429
            ? `Too many messages this hour. Try again ${res.headers.get("retry-after") ? `in ${Math.ceil(Number(res.headers.get("retry-after")) / 60)} min` : "later"}.`
            : res.status === 400 && /paused/i.test(body.error?.message ?? "")
              ? "The Claude task is paused at claude.ai/code/routines."
              : `Claude answered ${res.status}${body.error?.message ? `: ${body.error.message}` : ""}`;
      return { ok: false, error: why };
    }
    return { ok: true, sessionUrl: body.claude_code_session_url };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.name === "TimeoutError" ? "Claude took too long to answer. Check your internet and try again." : String(e) };
  }
}

function newRef() {
  return `r_${crypto.randomBytes(5).toString("hex")}`;
}

/** Save the message, send it to Claude, and log it on the Team activity log. */
export async function sendTeamMessage(toWho: string, text: string) {
  const ref = newRef();
  const [row] = await db.insert(teamMessages).values({ ref, toWho, text }).returning();
  const now = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  const payload = [`To: ${toWho} · Rapport request ${ref} · ${now} ET`, "", text].join("\n");
  const r = await fireClaude(payload);
  await db
    .update(teamMessages)
    .set(r.ok ? { status: "sent", sessionUrl: r.sessionUrl ?? null, error: null } : { status: "failed", error: r.error })
    .where(eq(teamMessages.id, row.id));
  if (r.ok)
    await logActivity({
      department: toWho,
      job: "Your direction",
      text: `You → ${toWho}: ${text}`,
      result: "Sent to Claude",
      status: "info",
      externalId: `ask:${ref}`,
    });
  return r;
}

export async function resendTeamMessage(id: number) {
  const [m] = await db.select().from(teamMessages).where(eq(teamMessages.id, id));
  if (!m || m.status !== "failed") return;
  await db.delete(teamMessages).where(eq(teamMessages.id, id));
  return sendTeamMessage(m.toWho, m.text);
}

export async function recentTeamMessages(limit = 30, toWho?: string) {
  return db
    .select()
    .from(teamMessages)
    .where(toWho ? eq(teamMessages.toWho, toWho) : undefined)
    .orderBy(desc(teamMessages.createdAt), desc(teamMessages.id))
    .limit(limit);
}

/** Called by the feed sync when an agent's activity row answers one of Hunter's messages. */
export async function recordReply(ref: string, text: string, link?: string) {
  await db
    .update(teamMessages)
    .set({ status: "answered", reply: text.slice(0, 4000), replyLink: link ?? null, repliedAt: new Date() })
    .where(eq(teamMessages.ref, ref));
}

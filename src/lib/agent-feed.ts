import "server-only";
import { and, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { agentActivity, approvals, DEPARTMENTS, type Department } from "@/db/schema";
import { readConfig, writeConfig } from "./config";
import { recordReply } from "./team-messages";
import { isAllPaused, isDepartmentPaused, pausedDepartments, setAllPausedConfig, setDepartmentPausedConfig } from "./automations-config";

export type ActivityInput = {
  department: Department | string;
  text: string;
  job?: string;
  result?: string;
  status?: "done" | "info" | "waiting" | "problem" | "paused";
  link?: string;
  source?: "rapport" | "n8n" | "claude";
  externalId?: string;
  at?: Date;
};

/** Record something an agent (or Rapport itself) did. Never throws: the feed must not break real work. */
export async function logActivity(a: ActivityInput) {
  try {
    await db
      .insert(agentActivity)
      .values({
        department: a.department,
        text: a.text.slice(0, 500),
        job: a.job ?? null,
        result: a.result ?? null,
        status: a.status ?? "done",
        link: a.link ?? null,
        source: a.source ?? "rapport",
        externalId: a.externalId ?? null,
        occurredAt: a.at ?? new Date(),
      })
      .onConflictDoNothing();
  } catch (e) {
    console.error("Could not log agent activity", e);
  }
}

export type ApprovalInput = {
  department: Department | string;
  title: string;
  detail?: string;
  gate?: (typeof approvals.$inferInsert)["gate"];
  ctaLabel?: string;
  link?: string;
  source?: "rapport" | "n8n" | "claude";
  externalId?: string;
};

/** Ask Hunter for an OK. Shows on the Dashboard under "Needs your OK". */
export async function requestApproval(a: ApprovalInput) {
  await db
    .insert(approvals)
    .values({
      department: a.department,
      title: a.title,
      detail: a.detail ?? null,
      gate: a.gate ?? "other",
      ctaLabel: a.ctaLabel ?? null,
      link: a.link ?? null,
      source: a.source ?? "rapport",
      externalId: a.externalId ?? null,
    })
    .onConflictDoNothing();
}

export async function waitingApprovals() {
  return db.select().from(approvals).where(eq(approvals.status, "waiting")).orderBy(desc(approvals.createdAt));
}

export async function waitingApprovalCount(): Promise<number> {
  try {
    const [r] = await db.select({ n: sql<number>`count(*)` }).from(approvals).where(eq(approvals.status, "waiting"));
    return r?.n ?? 0;
  } catch {
    return 0; // Table not there yet on first launch, before migrations finish.
  }
}

export async function recentActivity(limit = 8, department?: string, problemsOnly = false) {
  const where = and(
    department ? eq(agentActivity.department, department) : undefined,
    problemsOnly ? eq(agentActivity.status, "problem") : undefined,
  );
  return db.select().from(agentActivity).where(where).orderBy(desc(agentActivity.occurredAt), desc(agentActivity.id)).limit(limit);
}

/** Per department: things done since midnight, approvals waiting, and when each job last ran. */
export async function departmentStats(since: Date) {
  const [done, waiting, lastRuns] = await Promise.all([
    db
      .select({ d: agentActivity.department, n: sql<number>`count(*)` })
      .from(agentActivity)
      .where(and(gte(agentActivity.occurredAt, since), ne(agentActivity.status, "paused")))
      .groupBy(agentActivity.department),
    db
      .select({ d: approvals.department, n: sql<number>`count(*)` })
      .from(approvals)
      .where(eq(approvals.status, "waiting"))
      .groupBy(approvals.department),
    db
      .select({ d: agentActivity.department, job: agentActivity.job, at: sql<number>`max(${agentActivity.occurredAt})` })
      .from(agentActivity)
      .groupBy(agentActivity.department, agentActivity.job),
  ]);
  return DEPARTMENTS.map((d) => ({
    department: d,
    done: done.find((x) => x.d === d)?.n ?? 0,
    waiting: waiting.find((x) => x.d === d)?.n ?? 0,
    lastRuns: lastRuns.filter((x) => x.d === d && x.job).map((x) => ({ job: x.job as string, at: new Date(x.at * 1000) })),
  }));
}

// ---------- Pause and Stop all (shared with Automations through config.json) ----------

export function pauseState() {
  return { all: isAllPaused(), departments: pausedDepartments() };
}

export { isDepartmentPaused };

export function setDepartmentPaused(department: string, paused: boolean) {
  setDepartmentPausedConfig(department, paused);
}

export function setAllPaused(paused: boolean) {
  setAllPausedConfig(paused);
}

// ---------- n8n link ----------

type FeedPayload = {
  activity?: { id?: string; department?: string; job?: string; text?: string; result?: string; status?: string; link?: string; at?: string | number; replyTo?: string }[];
  approvals?: { id?: string; department?: string; gate?: string; title?: string; detail?: string; cta?: string; link?: string }[];
};

const STATUSES = new Set(["done", "info", "waiting", "problem", "paused"]);
const GATES = new Set(["spending", "first_contact", "contract", "goes_live", "goes_public", "other"]);

function toDate(v: string | number | undefined) {
  if (v == null) return new Date();
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(v);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

let running: Promise<void> | null = null;

/**
 * Pull new agent activity and approvals from the n8n feed, then send back decisions and the pause switches.
 * The agents live in the cloud and Rapport lives on this PC, so Rapport always calls out; nothing calls in.
 */
export function syncAgentFeed(): Promise<void> {
  if (running) return running;
  const cfg = readConfig();
  const url = cfg.agentFeedUrl?.trim();
  if (!url) return Promise.resolve();
  running = (async () => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cfg.agentFeedToken) headers["X-Rapport-Token"] = cfg.agentFeedToken;
    let gotA = 0;
    let gotP = 0;
    try {
      const since = cfg.agentFeedLastSync?.error ? 0 : Math.floor((cfg.agentFeedLastSync?.at ?? 0) / 1000) - 3600;
      const sep = url.includes("?") ? "&" : "?";
      const res = await fetch(`${url}${sep}since=${Math.max(0, since)}`, { headers, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`Feed answered ${res.status}`);
      const body = (await res.json()) as FeedPayload | FeedPayload[];
      const data: FeedPayload = Array.isArray(body) ? body[0] ?? {} : body;
      for (const a of data.activity ?? []) {
        if (!a.text || !a.department) continue;
        // An answer to one of Hunter's Team page messages: show it under that message too.
        if (a.replyTo && /^r_[a-f0-9]{6,20}$/.test(a.replyTo)) await recordReply(a.replyTo, a.text, a.link);
        await logActivity({
          department: a.department,
          text: a.text,
          job: a.job,
          result: a.result,
          status: STATUSES.has(a.status ?? "") ? (a.status as ActivityInput["status"]) : "done",
          link: a.link,
          source: "n8n",
          externalId: a.id ? `n8n:${a.id}` : undefined,
          at: toDate(a.at),
        });
        gotA++;
      }
      for (const p of data.approvals ?? []) {
        if (!p.title || !p.department || !p.id) continue;
        await requestApproval({
          department: p.department,
          title: p.title,
          detail: p.detail,
          gate: (GATES.has(p.gate ?? "") ? p.gate : "other") as ApprovalInput["gate"],
          ctaLabel: p.cta,
          link: p.link,
          source: "n8n",
          externalId: `n8n:${p.id}`,
        });
        gotP++;
      }

      const decided = await db
        .select()
        .from(approvals)
        .where(and(ne(approvals.status, "waiting"), eq(approvals.source, "n8n"), isNull(approvals.reportedAt)));
      const p = pauseState();
      const post = await fetch(url, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          type: "state",
          paused: p.all,
          pausedDepartments: p.departments,
          decisions: decided.map((d) => ({
            id: d.externalId?.replace(/^n8n:/, ""),
            decision: d.status,
            at: d.decidedAt ? d.decidedAt.toISOString() : null,
          })),
        }),
      });
      if (!post.ok) throw new Error(`Feed answered ${post.status} when sending decisions`);
      for (const d of decided) await db.update(approvals).set({ reportedAt: new Date() }).where(eq(approvals.id, d.id));
      writeConfig({ agentFeedLastSync: { at: Date.now(), activity: gotA, approvals: gotP } });
    } catch (e) {
      writeConfig({
        agentFeedLastSync: { at: Date.now(), activity: gotA, approvals: gotP, error: e instanceof Error ? e.message : String(e) },
      });
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Background feed sync every 15 minutes while the app is open (keeps n8n runs low; decisions sync right away). */
export function startAgentFeedTimer() {
  const g = globalThis as unknown as { __agentFeedTimer?: NodeJS.Timeout };
  if (g.__agentFeedTimer) return;
  const tick = () => {
    if (readConfig().agentFeedUrl) syncAgentFeed().catch(() => {});
  };
  setTimeout(tick, 10_000);
  g.__agentFeedTimer = setInterval(tick, 15 * 60_000);
}

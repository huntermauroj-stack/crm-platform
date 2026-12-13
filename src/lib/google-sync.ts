import "server-only";
import { fireAutomations } from "./automations";
import { logChange } from "./change-log";
import { logActivity } from "./agent-feed";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, contacts, tasks, type ContactStatus } from "@/db/schema";
import { readConfig, writeConfig, type GoogleSyncPart, type GoogleSyncProgress } from "./config";
import { gfetch, googleAccount, googleClient, googleItems } from "./google";

type GmailMessage = {
  id: string;
  threadId: string;
  snippet?: string;
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
};
type CalEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { email?: string; self?: boolean }[];
  organizer?: { email?: string };
};

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const MAX_MESSAGES = 400;
const SYNC_INTERVAL = 15 * 60_000;

function addresses(v: string | undefined) {
  if (!v) return [];
  return [...v.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((m) => m[0].toLowerCase());
}

async function contactEmailMap() {
  const rows = await db
    .select({ id: contacts.id, email: contacts.email, companyId: contacts.companyId, last: contacts.lastContactedAt })
    .from(contacts)
    .where(isNotNull(contacts.email));
  const map = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (r.email) map.set(r.email.trim().toLowerCase(), r);
  return map;
}

/** Gmail message ids already on a timeline (external ids look like "gmail:<messageId>:<contactId>"). */
async function syncedGmailIds() {
  const rows = await db.select({ e: activities.externalId }).from(activities).where(sql`${activities.externalId} like 'gmail:%'`);
  return new Set(rows.map((r) => r.e!.split(":")[1]));
}

async function touch(contactId: number, at: Date) {
  await db
    .update(contacts)
    .set({ lastContactedAt: at })
    .where(and(eq(contacts.id, contactId), sql`coalesce(${contacts.lastContactedAt}, 0) < ${Math.floor(at.getTime() / 1000)}`));
}

/** Pulls emails to and from your contacts into their timelines. */
async function syncGmail(progress: GoogleSyncProgress) {
  const map = await contactEmailMap();
  if (!map.size) return;
  const me = googleAccount()?.email?.toLowerCase();
  const emails = [...map.keys()];
  let fetched = 0;
  const seen = await syncedGmailIds();

  // Gmail search is limited in length, so ask about contacts in chunks.
  for (let i = progress.index ?? 0; i < emails.length; i += 20) {
    if (fetched >= MAX_MESSAGES) throw new Error("Message limit reached, more contacts pending");
    const chunk = emails.slice(i, i + 20);
    const q = `newer_than:${progress.days}d {${chunk.map((e) => `from:${e} to:${e} cc:${e}`).join(" ")}}`;
    const url = `${GMAIL}/messages?${new URLSearchParams({ q, maxResults: "100" })}`;
    for await (const { id } of googleItems<{ id: string }>(url, "messages", progress)) {
      if (seen.has(id)) continue;
      if (fetched >= MAX_MESSAGES) throw new Error("Message limit reached, more messages pending");
      seen.add(id);
      fetched++;
      const m = await gfetch<GmailMessage>(
        `${GMAIL}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`,
      );
      const h = Object.fromEntries((m.payload?.headers ?? []).map((x) => [x.name.toLowerCase(), x.value]));
      const from = addresses(h.from);
      const others = [...from, ...addresses(h.to), ...addresses(h.cc)].filter((a) => a !== me);
      const at = new Date(Number(m.internalDate ?? Date.now()));
      const outgoing = me ? from.includes(me) : false;
      for (const addr of new Set(others)) {
        const c = map.get(addr);
        if (!c) continue;
        const externalId = `gmail:${id}:${c.id}`;
        const res = await db
          .insert(activities)
          .values({
            type: "email",
            contactId: c.id,
            companyId: c.companyId,
            subject: `${outgoing ? "Sent" : "Received"}: ${h.subject || "(no subject)"}`,
            body: m.snippet ? decodeEntities(m.snippet) : null,
            occurredAt: at,
            externalId,
          })
          .onConflictDoNothing()
          .returning({ id: activities.id });
        if (res.length) {
          progress.added++;
          await touch(c.id, at);
        }
      }
    }
    progress.index = i + 20;
  }
}

/**
 * Reply labels from the pre-launch email reply assistant (n8n) become contact statuses here.
 * Labels live under "Pre-launch/" in Gmail (older "Blast/" names are still read).
 * Each labelled reply is applied once (a "note" activity records it), so a status you change
 * by hand later is never flipped back.
 */
const BLAST_LABELS: { label: string; status: ContactStatus | null; note: string; onlyFrom?: ContactStatus[] }[] = [
  { label: "Pre-launch/Unsubscribe", status: "do_not_contact", note: "Asked not to be emailed again" },
  { label: "Pre-launch/Booked", status: "opportunity", note: "Booked a Website Preview", onlyFrom: ["prospect", "lead"] },
  { label: "Pre-launch/Interested", status: "lead", note: "Replied interested", onlyFrom: ["prospect"] },
  { label: "Pre-launch/Question", status: "lead", note: "Replied with a question", onlyFrom: ["prospect"] },
  { label: "Pre-launch/Not interested", status: null, note: "Replied not interested" },
  { label: "Pre-launch/Needs Hunter", status: null, note: "Reply needs you (flagged by the reply assistant)" },
];

export async function syncBlastLabels(
  sinceDays: number,
  get: <T>(url: string) => Promise<T> = gfetch,
  progress: GoogleSyncProgress = { startedAt: Date.now(), days: sinceDays, added: 0 },
) {
  const map = await contactEmailMap();
  if (!map.size) return 0;
  for (let i = progress.index ?? 0; i < BLAST_LABELS.length; i++) {
    const rule = BLAST_LABELS[i];
    const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const oldName = rule.label.replace(/^Pre-launch\//, "Blast/");
    const q = `{label:${slug(rule.label)} label:${slug(oldName)}} newer_than:${sinceDays}d`;
    const url = `${GMAIL}/messages?${new URLSearchParams({ q, maxResults: "100" })}`;
    for await (const { id } of googleItems<{ id: string }>(url, "messages", progress, get)) {
      const externalId = `blastlabel:${id}:${rule.label}`;
      if (await db.query.activities.findFirst({ where: eq(activities.externalId, externalId) })) continue;
      const m = await get<GmailMessage>(`${GMAIL}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
      const h = Object.fromEntries((m.payload?.headers ?? []).map((x) => [x.name.toLowerCase(), x.value]));
      const c = addresses(h.from).map((a) => map.get(a)).find(Boolean);
      if (!c) continue;
      const res = await db
        .insert(activities)
        .values({
          type: "note",
          contactId: c.id,
          companyId: c.companyId,
          subject: `Pre-launch email: ${rule.note}`,
          body: m.snippet ? decodeEntities(m.snippet) : null,
          occurredAt: new Date(Number(m.internalDate ?? Date.now())),
          externalId,
        })
        .onConflictDoNothing()
        .returning({ id: activities.id });
      if (!res.length) continue;
      progress.added++;
      if (!rule.status) continue;
      const [cur] = await db.select({ status: contacts.status }).from(contacts).where(eq(contacts.id, c.id));
      if (!cur || cur.status === "do_not_contact" || cur.status === "client") continue;
      if (rule.onlyFrom && !rule.onlyFrom.includes(cur.status)) continue;
      await db.update(contacts).set({ status: rule.status }).where(eq(contacts.id, c.id));
      await logChange({ actor: "sync", actorName: "Gmail labels", entity: "contact", entityId: c.id, label: h.from ?? null, field: "status", before: cur.status, after: rule.status });
      await fireAutomations({ trigger: "contact_status", value: rule.status, contactId: c.id });
    }
    progress.index = i + 1;
  }
  return progress.added;
}

function decodeEntities(s: string) {
  return s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Pulls calendar events with your contacts as guests: past ones onto the timeline, upcoming ones into Tasks. */
async function syncCalendar(progress: GoogleSyncProgress) {
  const map = await contactEmailMap();
  if (!map.size) return;
  const now = Date.now();
  const p = new URLSearchParams({
    timeMin: new Date(progress.startedAt - 60 * 86_400_000).toISOString(),
    timeMax: new Date(progress.startedAt + 90 * 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${p}`;
  for await (const ev of googleItems<CalEvent>(url, "items", progress)) {
    if (ev.status === "cancelled") continue;
    const startStr = ev.start?.dateTime ?? ev.start?.date;
    if (!startStr) continue;
    const start = new Date(startStr);
    const guests = new Set([...(ev.attendees ?? []).filter((a) => !a.self).map((a) => a.email?.toLowerCase()), ev.organizer?.email?.toLowerCase()]);
    for (const g of guests) {
      const c = g ? map.get(g) : undefined;
      if (!c) continue;
      const title = ev.summary || "Meeting";
      const ext = `gcal:${ev.id}:${c.id}`;
      const res = await db
        .insert(activities)
        .values({
          type: "meeting",
          contactId: c.id,
          companyId: c.companyId,
          subject: `Calendar: ${title}`,
          body: [start.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }), ev.description?.slice(0, 1000)]
            .filter(Boolean)
            .join("\n\n"),
          occurredAt: start,
          externalId: ext,
        })
        .onConflictDoNothing()
        .returning({ id: activities.id });
      if (res.length) progress.added++;
      if (start.getTime() > now) {
        await db
          .insert(tasks)
          .values({ title, type: "meeting", contactId: c.id, dueAt: start, notes: ev.htmlLink ?? null, externalId: ext })
          .onConflictDoNothing();
        await db
          .update(contacts)
          .set({ nextFollowUpAt: start })
          .where(and(eq(contacts.id, c.id), sql`(${contacts.nextFollowUpAt} is null or ${contacts.nextFollowUpAt} < ${Math.floor(now / 1000)})`));
      } else if (res.length) {
        await touch(c.id, start);
      }
    }
  }
}

let running: Promise<{ emails: number; meetings: number }> | null = null;

export function googleReady() {
  return Boolean(googleClient() && googleAccount());
}

/** Runs one sync. Concurrent callers share the same run. */
export function syncGoogle(): Promise<{ emails: number; meetings: number }> {
  if (running) return running;
  running = (async () => {
    const last = readConfig().googleLastSync;
    const now = Date.now();
    const parts: Partial<Record<GoogleSyncPart, GoogleSyncProgress>> = last?.parts ?? {};
    const errors: string[] = [];

    async function run(name: GoogleSyncPart, sync: (progress: GoogleSyncProgress) => Promise<unknown>) {
      let progress = parts[name];
      // Skip completed work on retry, but keep healthy sources current on the next timer tick.
      if (progress?.done && now - progress.startedAt < SYNC_INTERVAL) return 0;
      // Keep the original query for a continuation. A fresh search must cover time spent offline.
      if (!progress || progress.done || (!progress.pageToken && !progress.index && !progress.added)) {
        const since = progress?.done ? progress.startedAt : last?.at;
        const days = since ? Math.max(2, Math.ceil((now - since) / 86_400_000) + 1) : 90;
        progress = {
          startedAt: now,
          days: name === "Gmail" ? Math.min(days, 365) : Math.min(Math.max(days, 14), 60),
          added: 0,
        };
        parts[name] = progress;
      }
      const before = progress.added;
      try {
        await sync(progress);
        progress.done = true;
      } catch (e) {
        errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
      return progress.added - before;
    }

    try {
      const emails = await run("Gmail", syncGmail);
      const meetings = await run("Calendar", syncCalendar);
      await run("Forms", async (progress) => {
        const { syncFormSubmissions } = await import("./form-intake");
        await syncFormSubmissions(progress.days, progress);
      });
      const labeled = await run("Labels", (progress) => syncBlastLabels(progress.days, gfetch, progress));
      if (emails || meetings || labeled)
        await logActivity({
          department: "Sales Support",
          job: "Inbox sync",
          text: [
            emails && `${emails} email${emails === 1 ? "" : "s"} logged`,
            meetings && `${meetings} meeting${meetings === 1 ? "" : "s"} added`,
            labeled && `${labeled} contact status${labeled === 1 ? "" : "es"} updated from Pre-launch labels`,
          ]
            .filter(Boolean)
            .join(", "),
          result: errors.length ? "Partial sync" : "Synced",
          status: errors.length ? "problem" : "done",
          link: "/emails",
        });
      const counts = { emails: parts.Gmail!.added, meetings: parts.Calendar!.added };
      if (errors.length) {
        const error = errors.join(", ");
        writeConfig({ googleLastSync: { at: last?.at ?? 0, ...counts, error, parts } });
        throw new Error(error);
      }
      // A resumed search may have started days ago. Leave its newer results for the next overlap.
      const at = Math.min(...Object.values(parts).map((part) => part?.startedAt ?? now));
      writeConfig({ googleLastSync: { at, ...counts } });
      return counts;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Background sync every 15 minutes while the app is open. */
export function startGoogleSyncTimer() {
  const g = globalThis as unknown as { __googleSyncTimer?: NodeJS.Timeout };
  if (g.__googleSyncTimer) return;
  const tick = () => {
    if (googleReady()) syncGoogle().catch(() => {});
  };
  setTimeout(tick, 20_000);
  g.__googleSyncTimer = setInterval(tick, SYNC_INTERVAL);
}

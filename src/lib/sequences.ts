import "server-only";
import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, sequenceEnrollments, sequences } from "@/db/schema";
import { isDepartmentPaused } from "./automations-config";
import { addDays } from "./format";
import { fillTemplate, mergeVars, missingFields } from "./google-links";
import { parseSteps } from "./sequence-defs";

/** Sequences only send on weekdays between 8 AM and 6 PM, your computer's time. */
function sendingHours(d = new Date()) {
  const day = d.getDay();
  const h = d.getHours();
  return day >= 1 && day <= 5 && h >= 8 && h < 18;
}

/** Did this contact write back (or get flagged by the reply labels) since the sequence started? */
async function repliedSince(contactId: number, since: Date) {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(activities)
    .where(
      and(
        eq(activities.contactId, contactId),
        sql`${activities.occurredAt} >= ${Math.floor(since.getTime() / 1000)}`,
        sql`((${activities.type} = 'email' and ${activities.subject} like 'Received%') or ${activities.subject} like 'Pre-launch email:%' or ${activities.type} in ('call','meeting'))`,
      ),
    );
  return (r?.n ?? 0) > 0;
}

/** The timer and the server action can load separate copies of this module. */
export function runSequences(force = false) {
  const g = globalThis as unknown as { __sequenceRun?: ReturnType<typeof sendDueSequences> };
  if (g.__sequenceRun) return g.__sequenceRun;
  const out = { sent: 0, replied: 0, finished: 0, errors: 0 };
  if (!force && !sendingHours()) return Promise.resolve(out);
  g.__sequenceRun = sendDueSequences(out).finally(() => {
    delete g.__sequenceRun;
  });
  return g.__sequenceRun;
}

async function sendDueSequences(out: { sent: number; replied: number; finished: number; errors: number }) {
  if (isDepartmentPaused("Sales Support")) return out;
  const { googleReady } = await import("./google-sync");
  if (!googleReady()) return out;
  const { GoogleRequestNotSent, sendGmail } = await import("./google");
  const { dailyLimit, sentToday } = await import("./email-templates");
  const limit = dailyLimit();
  let sentSoFar = await sentToday();
  const due = await db
    .select({ e: sequenceEnrollments, seq: sequences, c: contacts, company: companies.name })
    .from(sequenceEnrollments)
    .innerJoin(sequences, eq(sequences.id, sequenceEnrollments.sequenceId))
    .innerJoin(contacts, eq(contacts.id, sequenceEnrollments.contactId))
    .leftJoin(companies, eq(companies.id, contacts.companyId))
    .where(and(eq(sequenceEnrollments.status, "active"), eq(sequences.active, true), lte(sequenceEnrollments.nextAt, new Date())))
    .limit(50);
  for (const { e, seq, c, company } of due) {
    const stepMatch = and(eq(sequenceEnrollments.id, e.id), eq(sequenceEnrollments.step, e.step));
    const active = and(stepMatch, eq(sequenceEnrollments.status, "active"));
    const end = (status: "replied" | "finished" | "stopped" | "error", lastError?: string) =>
      db.update(sequenceEnrollments).set({ status, endedAt: new Date(), lastError: lastError ?? null }).where(active);
    if (c.status === "do_not_contact" || c.status === "client") {
      await end("stopped", c.status === "client" ? "Became a client" : "Do not contact");
      continue;
    }
    if (await repliedSince(c.id, e.startedAt)) {
      await end("replied");
      out.replied++;
      continue;
    }
    const steps = parseSteps(seq.steps);
    const step = steps[e.step];
    if (!step) {
      await end("finished");
      out.finished++;
      continue;
    }
    if (!c.email) {
      await end("error", "No email address");
      out.errors++;
      continue;
    }
    if (sentSoFar >= limit) break;
    const vars = mergeVars(c, company);
    const subjectSrc = step.subject || `Re: ${steps.slice(0, e.step).reverse().find((s) => s.subject)?.subject ?? (await lastSubject(c.id)) ?? "Quick follow-up"}`;
    const missing = missingFields(subjectSrc + step.body, vars);
    if (missing.length) {
      await end("error", `No ${missing.join(" or ")} for this contact`);
      out.errors++;
      continue;
    }
    const subject = fillTemplate(subjectSrc, vars).replace(/^(Re:\s*)+/i, "Re: ");
    const body = fillTemplate(step.body, vars);
    // Commit the claim before Gmail. Even a crash must leave this step visible and ineligible for retry.
    const review = "Send unconfirmed. Check Gmail Sent before sending manually.";
    const claim = await db.update(sequenceEnrollments).set({ status: "error", lastError: review }).where(active);
    if (!claim.rowsAffected) continue;
    const claimed = and(stepMatch, eq(sequenceEnrollments.status, "error"));
    let accepted = false;
    try {
      const sent = await sendGmail({ to: c.email, subject, body });
      accepted = true;
      out.sent++;
      sentSoFar++;
      const now = new Date();
      await db
        .insert(activities)
        .values({
          type: "email",
          contactId: c.id,
          companyId: c.companyId,
          subject: `Sent (Sequence: ${seq.name}): ${subject}`,
          body: `To: ${c.email}\n\n${body}`,
          occurredAt: now,
          externalId: `gmail:${sent.id}:${c.id}`,
        })
        .onConflictDoNothing();
      await db.update(contacts).set({ lastContactedAt: now, updatedAt: now }).where(eq(contacts.id, c.id));
      const next = steps[e.step + 1];
      await db
        .update(sequenceEnrollments)
        .set({
          step: e.step + 1,
          status: next ? "active" : "finished",
          nextAt: next ? addDays(now, Math.max(1, next.days)) : null,
          endedAt: next ? null : now,
          lastError: null,
        })
        .where(claimed);
      await new Promise((r) => setTimeout(r, 1200));
    } catch (err) {
      out.errors++;
      const msg = err instanceof Error ? err.message : String(err);
      // Retry only if the request never went out or Gmail definitely rejected it.
      if (!accepted && (err instanceof GoogleRequestNotSent || /^Google (400|401|403|404|429):/i.test(msg))) {
        await db.update(sequenceEnrollments).set({ status: "active", lastError: msg }).where(claimed);
        if (/^Google (400|404):/i.test(msg)) continue;
        break;
      }
      const lastError = accepted
        ? "Gmail accepted this email, but Rapport could not record it. Check Gmail Sent."
        : `${review} ${msg}`;
      await db.update(sequenceEnrollments).set({ lastError }).where(claimed);
      break;
    }
  }
  return out;
}

async function lastSubject(contactId: number) {
  const [r] = await db
    .select({ s: activities.subject })
    .from(activities)
    .where(and(eq(activities.contactId, contactId), eq(activities.type, "email"), sql`${activities.subject} like 'Sent%'`))
    .orderBy(sql`${activities.occurredAt} desc`)
    .limit(1);
  return r?.s?.replace(/^Sent( \([^)]*\))?:\s*/, "") ?? null;
}

/** Checks for due follow-ups every 15 minutes while Rapport is open. */
export function startSequenceTimer() {
  const g = globalThis as unknown as { __seqTimer?: NodeJS.Timeout };
  if (g.__seqTimer) return;
  setTimeout(() => void runSequences().catch((e) => console.error("Sequences failed", e)), 90_000);
  g.__seqTimer = setInterval(() => void runSequences().catch((e) => console.error("Sequences failed", e)), 15 * 60_000);
}

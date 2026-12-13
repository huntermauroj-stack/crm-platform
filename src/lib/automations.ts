import "server-only";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  automationRules,
  automationRuns,
  companies,
  contacts,
  deals,
  listMembers,
  lists,
  projects,
  tasks,
  type AutomationRule,
  type Contact,
  type Deal,
} from "@/db/schema";
import { isAllPaused, isDepartmentPaused } from "./automations-config";
import { logActivity } from "./agent-feed";
import { addDays, fullName } from "./format";
import { STAGE_LABELS, STATUS_LABELS } from "./labels";
import { logChange } from "./change-log";
import { createProjectWithSteps } from "./delivery";
import { findPreviewLink } from "./google-links";
import { parseActions, type AutomationAction, type TriggerKey } from "./automation-defs";

export type AutomationEvent = {
  trigger: Exclude<TriggerKey, "contact_idle" | "deal_stuck">;
  /** Deal stage, call outcome, contact status, or the finished task's title. */
  value?: string | null;
  contactId?: number | null;
  dealId?: number | null;
};

/** Rules can trigger other rules (e.g. "set status" fires status rules), but only this many levels deep. */
const MAX_DEPTH = 3;
/** Time-based rules act on at most this many contacts or deals per rule per check, so enabling one never floods Tasks. */
const MAX_PER_SWEEP = 25;
const TIMED_BATCH_SIZE = 500;

export function automationsPaused(department?: string) {
  return department ? isDepartmentPaused(department) : isAllPaused();
}

/**
 * Runs every enabled rule that matches the event. Never throws: an automation problem must not break
 * logging a call or moving a deal.
 */
export async function fireAutomations(ev: AutomationEvent, depth = 0, seen: number[] = []) {
  if (depth >= MAX_DEPTH) return;
  try {
    if (automationsPaused()) return;
    const rules = await db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.trigger, ev.trigger), eq(automationRules.enabled, true)));
    if (!rules.length) return;
    const ctx = await loadContext(ev.contactId ?? null, ev.dealId ?? null);
    for (const rule of rules) {
      if (seen.includes(rule.id) || automationsPaused(rule.department)) continue;
      if (!valueMatches(rule, ev)) continue;
      if (!contactMatches(rule, ctx.contact)) continue;
      await runRule(rule, ev.trigger, ctx, depth, [...seen, rule.id]);
    }
  } catch (e) {
    console.error("Automation failed", e);
  }
}

function valueMatches(rule: AutomationRule, ev: AutomationEvent) {
  const want = rule.triggerValue?.trim();
  if (!want) return true;
  if (ev.trigger === "task_done") return (ev.value ?? "").toLowerCase().includes(want.toLowerCase());
  return ev.value === want;
}

function contactMatches(rule: AutomationRule, contact: Contact | null) {
  if (rule.onlyStatus && contact?.status !== rule.onlyStatus) return false;
  return tagMatches(rule.onlyTag, contact?.tags);
}

function tagMatches(onlyTag: string | null, tags: string | null | undefined) {
  if (!onlyTag) return true;
  const values = (tags ?? "").toLowerCase().split(/[,;]/).map((t) => t.trim());
  return values.includes(onlyTag.trim().toLowerCase());
}

type Ctx = { contact: Contact | null; deal: Deal | null; company: string | null };

async function loadContext(contactId: number | null, dealId: number | null): Promise<Ctx> {
  const deal = dealId ? ((await db.query.deals.findFirst({ where: eq(deals.id, dealId) })) ?? null) : null;
  const cId = contactId ?? deal?.contactId ?? null;
  const contact = cId ? ((await db.query.contacts.findFirst({ where: eq(contacts.id, cId) })) ?? null) : null;
  const coId = deal?.companyId ?? contact?.companyId ?? null;
  const co = coId ? await db.query.companies.findFirst({ where: eq(companies.id, coId) }) : null;
  return { contact, deal, company: co?.name ?? null };
}

function merge(text: string, ctx: Ctx) {
  const name = ctx.contact ? fullName(ctx.contact) : (ctx.company ?? "this client");
  return text
    .replace(/\{name\}/g, name)
    .replace(/\{first\}/g, ctx.contact?.firstName ?? name)
    .replace(/\{company\}/g, ctx.company ?? name)
    .replace(/\{deal\}/g, ctx.deal?.name ?? ctx.company ?? name)
    .replace(/\{stage\}/g, ctx.deal ? STAGE_LABELS[ctx.deal.stage] : "");
}

async function runRule(rule: AutomationRule, trigger: TriggerKey, ctx: Ctx, depth: number, seen: number[]) {
  const done: string[] = [];
  const follow: AutomationEvent[] = [];
  let ok = true;
  for (const action of parseActions(rule.actions)) {
    try {
      const r = await runAction(action, rule, trigger, ctx);
      if (r.did) done.push(r.did);
      if (r.then) follow.push(r.then);
    } catch (e) {
      ok = false;
      done.push(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const now = new Date();
  await db.insert(automationRuns).values({
    ruleId: rule.id,
    trigger,
    contactId: ctx.contact?.id ?? null,
    dealId: ctx.deal?.id ?? null,
    ok,
    detail: done.join(" · ") || "Nothing to do",
    createdAt: now,
  });
  await logActivity({
    department: rule.department,
    job: rule.name,
    text: describe(trigger, ctx),
    result: done.join(" · ") || "Nothing to do",
    status: ok ? "done" : "problem",
    link: "/automations",
  });
  await db
    .update(automationRules)
    .set({ runCount: sql`${automationRules.runCount} + 1`, lastRunAt: now })
    .where(eq(automationRules.id, rule.id));
  for (const ev of follow) await fireAutomations(ev, depth + 1, seen);
}

async function runAction(
  a: AutomationAction,
  rule: AutomationRule,
  trigger: TriggerKey,
  ctx: Ctx,
): Promise<{ did?: string; then?: AutomationEvent }> {
  const c = ctx.contact;
  switch (a.kind) {
    case "task": {
      const due = addDays(new Date(), a.dueDays);
      due.setHours(9, 0, 0, 0);
      const title = merge(a.title, ctx);
      const [t] = await db.insert(tasks).values({
        title,
        type: a.taskType,
        contactId: c?.id ?? null,
        dealId: ctx.deal?.id ?? null,
        dueAt: due,
        notes: `Created by automation: ${rule.name}`,
      }).returning({ id: tasks.id });
      await logChange({ actor: "automation", actorName: rule.name, entity: "task", entityId: t.id, label: title, field: "created" });
      if (c && (!c.nextFollowUpAt || c.nextFollowUpAt > due)) await db.update(contacts).set({ nextFollowUpAt: due }).where(eq(contacts.id, c.id));
      return { did: `Task: ${title}` };
    }
    case "status": {
      if (!c) return {};
      if (c.status === a.status) return {};
      if (c.status === "do_not_contact") return { did: "Skipped status change (do not contact)" };
      await db.update(contacts).set({ status: a.status, updatedAt: new Date() }).where(eq(contacts.id, c.id));
      await logChange({ actor: "automation", actorName: rule.name, entity: "contact", entityId: c.id, label: fullName(c), field: "status", before: c.status, after: a.status });
      c.status = a.status;
      return { did: `Status → ${STATUS_LABELS[a.status]}`, then: { trigger: "contact_status", value: a.status, contactId: c.id } };
    }
    case "tag": {
      if (!c) return {};
      const tags = (c.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
      if (tags.some((t) => t.toLowerCase() === a.tag.toLowerCase())) return {};
      tags.push(a.tag);
      await logChange({ actor: "automation", actorName: rule.name, entity: "contact", entityId: c.id, label: fullName(c), field: "tags", before: c.tags ?? "", after: tags.join(", ") });
      await db.update(contacts).set({ tags: tags.join(", "), updatedAt: new Date() }).where(eq(contacts.id, c.id));
      c.tags = tags.join(", ");
      return { did: `Tag: ${a.tag}` };
    }
    case "list": {
      if (!c) return {};
      const list = await db.query.lists.findFirst({ where: eq(lists.id, a.listId) });
      if (!list) throw new Error("call list no longer exists");
      const [{ pos }] = await db
        .select({ pos: sql<number>`coalesce(max(${listMembers.position}), -1) + 1` })
        .from(listMembers)
        .where(eq(listMembers.listId, a.listId));
      await db.insert(listMembers).values({ listId: a.listId, contactId: c.id, position: pos }).onConflictDoNothing();
      return { did: `Added to ${list.name}` };
    }
    case "deal_stage": {
      let deal = ctx.deal;
      if (!deal && c) {
        deal =
          (await db.query.deals.findFirst({
            where: and(eq(deals.contactId, c.id), sql`${deals.stage} not in ('won','lost')`),
          })) ?? null;
      }
      if (!deal || deal.stage === a.stage) return {};
      await db.update(deals).set({ stage: a.stage, updatedAt: new Date() }).where(eq(deals.id, deal.id));
      await logChange({ actor: "automation", actorName: rule.name, entity: "deal", entityId: deal.id, label: deal.name, field: "stage", before: deal.stage, after: a.stage });
      deal.stage = a.stage;
      ctx.deal = deal;
      return { did: `Deal → ${STAGE_LABELS[a.stage]}`, then: { trigger: "deal_stage", value: a.stage, dealId: deal.id, contactId: c?.id } };
    }
    case "note": {
      if (!c && !ctx.deal) return {};
      await db.insert(activities).values({
        type: "note",
        contactId: c?.id ?? null,
        companyId: c?.companyId ?? ctx.deal?.companyId ?? null,
        dealId: ctx.deal?.id ?? null,
        subject: `Automation: ${rule.name}`,
        body: merge(a.text, ctx),
      });
      return { did: "Note added" };
    }
    case "project": {
      if (!c && !ctx.deal) return {};
      if (ctx.deal) {
        const existing = await db.query.projects.findFirst({ where: eq(projects.dealId, ctx.deal.id) });
        if (existing) return {};
      }
      const name = ctx.company ?? (c ? fullName(c) : (ctx.deal?.name ?? "New site"));
      const id = await createProjectWithSteps({
        name,
        contactId: c?.id ?? null,
        companyId: c?.companyId ?? ctx.deal?.companyId ?? null,
        dealId: ctx.deal?.id ?? null,
        previewUrl: findPreviewLink(c?.notes) || null,
      });
      await logChange({ actor: "automation", actorName: rule.name, entity: "project", entityId: id, label: name, field: "created" });
      return { did: `Delivery project started: ${name}` };
    }
    case "webhook": {
      const body = {
        source: "rapport",
        department: rule.department,
        job: rule.name,
        text: describe(trigger, ctx),
        result: "fired",
        needsApproval: a.needsApproval === true,
        at: new Date().toISOString(),
        trigger,
        contact: c
          ? { id: c.id, name: fullName(c), phone: c.phone, email: c.email, status: c.status, tags: c.tags, company: ctx.company }
          : null,
        deal: ctx.deal ? { id: ctx.deal.id, name: ctx.deal.name, stage: ctx.deal.stage, value: ctx.deal.value, billing: ctx.deal.billing, service: ctx.deal.service } : null,
      };
      const res = await fetch(a.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`webhook answered ${res.status}`);
      return { did: `Sent to ${new URL(a.url).host}` };
    }
  }
}

function describe(trigger: TriggerKey, ctx: Ctx) {
  const who = ctx.company ?? (ctx.contact ? fullName(ctx.contact) : "Someone");
  switch (trigger) {
    case "deal_stage":
      return `${who}: deal moved to ${ctx.deal ? STAGE_LABELS[ctx.deal.stage] : "a new stage"}`;
    case "contact_status":
      return `${who} is now ${ctx.contact ? STATUS_LABELS[ctx.contact.status] : "updated"}`;
    case "call_logged":
      return `Call logged with ${who}`;
    case "contact_created":
      return `New contact: ${who}`;
    case "task_done":
      return `Task done for ${who}`;
    case "contact_idle":
      return `No contact with ${who} in a while`;
    case "deal_stuck":
      return `${who}: deal is stuck in ${ctx.deal ? STAGE_LABELS[ctx.deal.stage] : "one stage"}`;
  }
}

// ---------- Time-based rules ----------

/** Checks the "in a while" / "too long" rules. Each fires once per contact (until you talk again) or deal (until it moves). */
export async function runTimedAutomations() {
  let fired = 0;
  try {
    if (automationsPaused()) return 0;
    const rules = await db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.enabled, true), inArray(automationRules.trigger, ["contact_idle", "deal_stuck"])));
    for (const rule of rules) {
      if (automationsPaused(rule.department) || !rule.days || rule.days < 1) continue;
      const cutoff = Math.floor(addDays(new Date(), -rule.days).getTime() / 1000);
      const idle = rule.trigger === "contact_idle";
      const stage = rule.triggerValue?.trim();
      const candidates = idle
        ? sql`
          select c.id, coalesce(c.last_contacted_at, c.created_at) as since, c.status, c.tags
          from contacts c
          where c.status != 'do_not_contact'
            and not exists (
              select 1 from automation_runs r
              where r.rule_id = ${rule.id} and r.contact_id = c.id
                and r.created_at >= coalesce(c.last_contacted_at, c.created_at)
            )`
        : sql`
          select d.id, d.updated_at as since, c.status, c.tags
          from deals d left join contacts c on c.id = d.contact_id
          where ${stage ? sql`d.stage = ${stage}` : sql`d.stage not in ('won','lost')`}
            and not exists (
              select 1 from automation_runs r
              where r.rule_id = ${rule.id} and r.deal_id = d.id
                and r.created_at >= d.updated_at
            )`;

      let n = 0;
      let after = sql``;
      while (n < MAX_PER_SWEEP) {
        const rows = await db.all<{ id: number; since: number; tags: string | null }>(sql`
          select id, since, tags from (${candidates})
          where since < ${cutoff}
            ${rule.onlyStatus ? sql`and status = ${rule.onlyStatus}` : sql``}
            ${after}
          order by since, id
          limit ${TIMED_BATCH_SIZE}`);
        for (const { id, tags } of rows) {
          if (n >= MAX_PER_SWEEP) break;
          if (!tagMatches(rule.onlyTag, tags)) continue;
          const ctx = idle ? await loadContext(id, null) : await loadContext(null, id);
          if (!contactMatches(rule, ctx.contact)) continue;
          await runRule(rule, idle ? "contact_idle" : "deal_stuck", ctx, 0, [rule.id]);
          n++;
        }
        if (rows.length < TIMED_BATCH_SIZE) break;
        // Runs remove candidates, so resume after the last row instead of using an offset.
        const last = rows[rows.length - 1];
        after = sql`and (since, id) > (${last.since}, ${last.id})`;
      }
      fired += n;
    }
  } catch (e) {
    console.error("Timed automations failed", e);
  }
  return fired;
}

/** Checks time-based rules a minute after start, then every 30 minutes while the app is open. */
export function startAutomationTimer() {
  const g = globalThis as unknown as { __automationTimer?: NodeJS.Timeout };
  if (g.__automationTimer) return;
  setTimeout(() => void runTimedAutomations(), 60_000);
  g.__automationTimer = setInterval(() => void runTimedAutomations(), 30 * 60_000);
}

/** Recent runs since a time, used by the page. */
export async function recentRunCount(since: Date) {
  const [r] = await db.select({ n: sql<number>`count(*)` }).from(automationRuns).where(gt(automationRuns.createdAt, since));
  return r?.n ?? 0;
}

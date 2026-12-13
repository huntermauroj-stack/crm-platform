import "./setup";
import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, automationRules, changeLog, companies, contacts, deals, listMembers, lists, tasks } from "@/db/schema";
import { OUTCOME_LABELS } from "@/lib/labels";

// Load the action with a local stand-in for background analysis.
const ideas = { queueOpportunityRefresh: () => {} };
const id = require.resolve("@/lib/ideas");
require.cache[id] = Object.assign(new Module(id), { exports: ideas, loaded: true });

for (const [outcome, days, status, stage] of [
  ["connected", 3, "lead", "contacted"],
  ["meeting_booked", null, "opportunity", "discovery"],
  ["not_interested", null, "prospect", "lost"],
  ["call_back", 2, "lead", "contacted"],
  ["voicemail", 2, "prospect", "contacted"],
  ["no_answer", 1, "prospect", "contacted"],
  ["gatekeeper", 2, "prospect", "contacted"],
  ["wrong_number", null, "prospect", "contacted"],
] as const) {
  test(`logCall applies the ${outcome} rules and advances the list`, async () => {
    const { logCall } = await import("@/lib/actions");
    const [{ id: contactId }] = await db.insert(contacts).values({
      firstName: "Ada", lastName: "Lee", phone: "5550100", notes: "Existing", nextFollowUpAt: new Date(0),
    }).returning();
    const [{ id: listId }] = await db.insert(lists).values({ name: "Calls" }).returning();
    await db.insert(listMembers).values({ contactId, listId, attempts: 2 });
    await db.insert(deals).values({ contactId, name: "Plan", stage: "contacted" });
    await db.insert(tasks).values([
      { contactId, type: "call", title: "Call" },
      { contactId, type: "email", title: "Email" },
      { contactId, type: "call", title: "Earlier call", completedAt: new Date(0) },
    ]);

    const { activityId } = await logCall({ contactId, listId, outcome, durationMin: 1.25 });
    const calls = await db.select().from(activities).where(eq(activities.contactId, contactId));
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.deepEqual([call.id, call.type, call.outcome, call.subject, call.durationSec],
      [activityId, "call", outcome, OUTCOME_LABELS[outcome], 75]);
    const at = call.occurredAt;
    const due = days === null ? null : new Date(at.getFullYear(), at.getMonth(), at.getDate() + days, 9);
    const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
    assert.ok(contact);
    assert.equal(contact.status, status);
    assert.deepEqual(contact.lastContactedAt, at);
    assert.deepEqual(contact.nextFollowUpAt, due);
    assert.equal(contact.notes, outcome === "wrong_number" ? "Existing\nWrong number: 5550100" : "Existing");
    const rows = await db.select().from(tasks).where(eq(tasks.contactId, contactId)).orderBy(tasks.id);
    assert.deepEqual(rows.map((t) => t.completedAt), due ? [at, null, new Date(0), null] : [at, null, new Date(0)]);
    if (due) {
      assert.equal(rows[3].type, "call");
      assert.equal(rows[3].title, `Follow up with Ada Lee (${OUTCOME_LABELS[outcome].toLowerCase()})`);
      assert.deepEqual(rows[3].dueAt, due);
    }
    assert.deepEqual(await db.select({ stage: deals.stage }).from(deals).where(eq(deals.contactId, contactId)), [{ stage }]);
    const member = await db.query.listMembers.findFirst({ where: eq(listMembers.listId, listId) });
    assert.deepEqual(member && [member.done, member.attempts, member.lastOutcome, member.lastAttemptAt], [true, 3, outcome, at]);
  });
}

test("a meeting creates a company deal after a win and later calls respect advanced stages and explicit dates", async () => {
  const { logCall } = await import("@/lib/actions");
  const [company] = await db.insert(companies).values({ name: "Maple" }).returning();
  const [{ id: contactId }] = await db.insert(contacts).values({ firstName: "Sam", companyId: company.id, status: "client" }).returning();
  await db.insert(deals).values({ contactId, name: "Old", stage: "won" });
  await logCall({ contactId, outcome: "meeting_booked", followUpAt: "2027-03-15" });
  const contact = () => db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  assert.deepEqual((await contact())?.nextFollowUpAt, new Date(2027, 2, 15, 9));
  await logCall({ contactId, outcome: "connected", followUpAt: "" });
  assert.equal((await contact())?.nextFollowUpAt, null);
  await logCall({ contactId, outcome: "not_interested" });
  assert.equal((await contact())?.status, "client");
  const rows = await db.select().from(deals).where(eq(deals.contactId, contactId)).orderBy(deals.id);
  assert.deepEqual(rows.map((d) => [d.name, d.stage]), [["Old", "won"], ["Maple", "discovery"]]);
  assert.equal(rows[1].companyId, company.id);
  assert.equal((await db.select().from(tasks).where(eq(tasks.contactId, contactId))).length, 1);
});

test("a failed list update rolls back the entire call and only a committed retry starts analysis and automations", async (t) => {
  const { logCall } = await import("@/lib/actions");
  const [contact] = await db.insert(contacts).values({ firstName: "Jo" }).returning();
  const contactId = contact.id;
  const [{ id: listId }] = await db.insert(lists).values({ name: "Retry" }).returning();
  const [member] = await db.insert(listMembers).values({ contactId, listId }).returning();
  const [task] = await db.insert(tasks).values({ contactId, title: "Call", type: "call" }).returning();
  const membership = () => db.query.listMembers.findFirst({ where: eq(listMembers.listId, listId) });
  const scans: Promise<number | undefined>[] = [];
  t.mock.method(ideas, "queueOpportunityRefresh", () => {
    scans.push(membership().then((row) => row?.attempts));
  });
  const seen: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    seen.push(`${new URL(url).pathname}:${(await membership())?.attempts}`);
    return new Response();
  });
  const triggers = ["contact_status", "deal_stage", "call_logged"];
  const rules = await db.insert(automationRules).values(triggers.map((trigger) => ({
    name: trigger, trigger,
    actions: JSON.stringify([{ kind: "webhook", url: `https://example.invalid/${trigger}` }]),
  }))).returning({ id: automationRules.id });
  t.after(async () => {
    await db.delete(automationRules).where(inArray(automationRules.id, rules.map((rule) => rule.id)));
  });
  const input = { contactId, listId, outcome: "meeting_booked", notes: "  Discuss pricing  ", followUpAt: "2027-04-05" } as const;
  await db.$client.execute(`CREATE TRIGGER fail_list AFTER UPDATE ON list_members
    BEGIN SELECT RAISE(ABORT, 'forced list failure'); END`);
  try {
    await assert.rejects(logCall(input), (err: unknown) =>
      err instanceof Error && err.cause instanceof Error && err.cause.message.includes("forced list failure"));
  } finally {
    await db.$client.execute("DROP TRIGGER fail_list");
  }
  const calls = () => db.select().from(activities).where(eq(activities.contactId, contactId));
  const changes = () => db.select().from(changeLog).where(eq(changeLog.label, contact.firstName)).orderBy(changeLog.id);
  assert.deepEqual(await calls(), []);
  assert.deepEqual(await db.select().from(tasks).where(eq(tasks.contactId, contactId)), [task]);
  assert.deepEqual(await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }), contact);
  assert.deepEqual(await db.select().from(deals).where(eq(deals.contactId, contactId)), []);
  assert.deepEqual(await membership(), member);
  assert.deepEqual(await changes(), []);
  assert.equal(scans.length, 0);
  assert.deepEqual(seen, []);

  const { activityId } = await logCall(input);
  assert.deepEqual((await calls()).map((c) => [c.id, c.body]), [[activityId, "Discuss pricing"]]);
  const rows = await db.select().from(tasks).where(eq(tasks.contactId, contactId)).orderBy(tasks.id);
  assert.equal(rows.length, 2);
  assert.ok(rows[0].completedAt);
  assert.deepEqual(rows[1].dueAt, new Date(2027, 3, 5, 9));
  assert.deepEqual((await changes()).map((c) => [c.field, c.before, c.after]), [
    ["status", "prospect", "opportunity"], ["created", null, "discovery"],
  ]);
  assert.deepEqual(await Promise.all(scans), [1]);
  assert.deepEqual(seen, triggers.map((trigger) => `/${trigger}:1`));
});

import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRules, automationRuns, contacts, deals } from "@/db/schema";
import { runTimedAutomations } from "@/lib/automations";

const old = new Date("2020-01-01");

test("contact_idle reaches matches past 500 misses and fires for the oldest 25 per sweep", async () => {
  const [rule] = await db.insert(automationRules).values({
    name: "Idle leads", trigger: "contact_idle", days: 7, onlyStatus: "lead", onlyTag: " vip ",
    actions: JSON.stringify([{ kind: "note", text: "Follow up" }]),
  }).returning();
  await db.insert(contacts).values(Array.from({ length: 500 }, () => ({
    firstName: "Other", status: "lead" as const, tags: "VIPs", createdAt: old,
  })));
  const matches = await db.insert(contacts).values(Array.from({ length: 26 }, (_, i) => ({
    firstName: "Match", status: "lead" as const, tags: "New; ViP , West", createdAt: old,
    lastContactedAt: new Date(old.getTime() + (26 - i) * 1000),
  }))).returning({ id: contacts.id, at: contacts.lastContactedAt });
  const expected = matches.sort((a, b) => a.at!.getTime() - b.at!.getTime()).map((c) => c.id);
  const runs = () => db.select({ id: automationRuns.contactId, ok: automationRuns.ok }).from(automationRuns)
    .where(eq(automationRuns.ruleId, rule.id)).orderBy(automationRuns.id);

  assert.equal(await runTimedAutomations(), 25);
  assert.deepEqual(await runs(), expected.slice(0, 25).map((id) => ({ id, ok: true })));
  assert.equal(await runTimedAutomations(), 1);
  assert.deepEqual(await runs(), expected.map((id) => ({ id, ok: true })));
});

test("deal_stuck continues across tied timestamps after an earlier match leaves the batch", async () => {
  const [rule] = await db.insert(automationRules).values({
    name: "Stuck proposals", trigger: "deal_stuck", triggerValue: "proposal", days: 7,
    onlyStatus: "client", onlyTag: "priority", actions: JSON.stringify([{ kind: "note", text: "Check proposal" }]),
  }).returning();
  const [client, other, lead] = await db.insert(contacts).values([
    { firstName: "Client", status: "client", tags: "West, Priority" },
    { firstName: "Other", status: "client", tags: "Low priority" },
    { firstName: "Lead", status: "lead", tags: "Priority" },
  ]).returning();
  const proposal = { name: "Proposal", stage: "proposal" as const, updatedAt: old };
  await db.insert(deals).values([
    { ...proposal, contactId: lead.id },
    { ...proposal, contactId: client.id, stage: "won" },
  ]);
  const [first] = await db.insert(deals).values({ ...proposal, contactId: client.id }).returning();
  await db.insert(deals).values(Array.from({ length: 499 }, () => ({ ...proposal, contactId: other.id })));
  const [last] = await db.insert(deals).values({ ...proposal, contactId: client.id }).returning();

  assert.equal(await runTimedAutomations(), 2);
  const runs = await db.select({ id: automationRuns.dealId }).from(automationRuns)
    .where(eq(automationRuns.ruleId, rule.id)).orderBy(automationRuns.id);
  assert.deepEqual(runs, [{ id: first.id }, { id: last.id }]);
  assert.equal(await runTimedAutomations(), 0);
});

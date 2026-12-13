import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq, notInArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, contacts, contracts, listMembers, lists, tasks } from "@/db/schema";
import { logCall } from "@/lib/actions";
import { callableContact, listCallIds, nextListCall, remainingCalls } from "@/lib/call-list-queries";
import { writeConfig } from "@/lib/config";
import { sendContract } from "@/lib/contract-actions";
import { createMeetingViaCalendar, logGmailEmail, sendViaGmail } from "@/lib/google-actions";
import { contactTasks } from "@/lib/task-queries";

test("both call queues and remaining counts follow current status without changing membership", async () => {
  const [{ id: listId }] = await db.insert(lists).values({ name: "Calls" }).returning();
  const [blocked, done, lead, client] = await db.insert(contacts).values([
    { firstName: "Alex", status: "do_not_contact" },
    { firstName: "Sam" },
    { firstName: "Jo", status: "lead" },
    { firstName: "Max", status: "client" },
  ]).returning();
  await db.insert(listMembers).values([
    { listId, contactId: blocked.id, position: 1 },
    { listId, contactId: done.id, position: 2, done: true },
    { listId, contactId: client.id, position: 3 },
    { listId, contactId: lead.id, position: 4 },
  ]);
  const counts = () => db.select({ remaining: remainingCalls }).from(listMembers)
    .leftJoin(contacts, callableContact).where(eq(listMembers.listId, listId));

  assert.equal((await nextListCall(listId))[0].c.id, client.id);
  assert.deepEqual(await listCallIds(listId), [{ id: client.id }, { id: lead.id }]);
  assert.deepEqual(await listCallIds(listId, notInArray(contacts.id, [client.id])), [{ id: lead.id }]);
  assert.deepEqual(await counts(), [{ remaining: 2 }]);

  await db.update(contacts).set({ status: "do_not_contact" }).where(eq(contacts.id, client.id));
  await db.update(listMembers).set({ done: true }).where(eq(listMembers.contactId, lead.id));
  assert.deepEqual(await nextListCall(listId), []);
  assert.deepEqual(await listCallIds(listId), []);
  assert.deepEqual(await counts(), [{ remaining: 0 }]);
  await db.update(contacts).set({ status: "lead" }).where(eq(contacts.id, blocked.id));
  assert.equal((await nextListCall(listId))[0].c.id, blocked.id);
});

test("blocked Gmail, contract and invitation sends never reach Google or change records", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ id: "test", htmlLink: "test" }));
  writeConfig({
    googleClientId: "test", googleClientSecret: "test",
    google: { accessToken: "test", refreshToken: "test", expiresAt: Date.now() + 60000 },
  });
  const [contact] = await db.insert(contacts).values({ firstName: "Ari", status: "do_not_contact" }).returning();
  const contactId = contact.id;
  const [contract] = await db.insert(contracts).values({ contactId, title: "Agreement", body: "Terms" }).returning();
  const email = { contactId, to: "ari@example.com", subject: "Hello", body: "Hi" };
  const meeting = { contactId, title: "Review", startIso: new Date().toISOString(), durationMin: 30 };

  assert.match((await sendViaGmail(email))?.error ?? "", /do not contact/i);
  assert.match((await sendContract(contract.id, { ...email, message: "Terms" }))?.error ?? "", /do not contact/i);
  assert.match((await createMeetingViaCalendar({ ...meeting, guest: email.to })).error ?? "", /do not contact/i);
  await assert.rejects(sendViaGmail({ ...email, contactId: -1 }), /Contact not found/);
  assert.equal(request.mock.callCount(), 0);
  assert.deepEqual(await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }), contact);
  assert.deepEqual(await db.query.contracts.findFirst({ where: eq(contracts.id, contract.id) }), contract);
  assert.deepEqual(await db.select().from(activities).where(eq(activities.contactId, contactId)), []);
  assert.deepEqual(await contactTasks(contactId), []);

  await createMeetingViaCalendar(meeting);
  assert.equal(request.mock.callCount(), 1);
  await db.update(contacts).set({ status: "lead" }).where(eq(contacts.id, contactId));
  await sendViaGmail(email);
  assert.equal(request.mock.callCount(), 2);
  const history = await db.select({ type: activities.type }).from(activities)
    .where(eq(activities.contactId, contactId)).orderBy(activities.id);
  assert.deepEqual(history, [{ type: "meeting" }, { type: "email" }]);
  const updated = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  assert.equal(updated?.email, email.to);
  assert.ok(updated?.lastContactedAt);
});

test("do not contact keeps tasks and manual activity logging available without a dial shortcut", async () => {
  const [{ id: contactId }] = await db.insert(contacts).values({
    firstName: "Eli", mobile: "5550100", status: "do_not_contact",
  }).returning();
  await db.insert(tasks).values({ contactId, title: "Review", type: "call" });
  const [task] = await contactTasks(contactId);
  assert.equal(task.contactPhone, null);
  await logCall({ contactId, outcome: "connected", followUpAt: "" });
  await logGmailEmail({ contactId, subject: "Previous email", body: "Filed" });
  const rows = await db.select({ type: activities.type }).from(activities)
    .where(eq(activities.contactId, contactId)).orderBy(activities.id);
  assert.deepEqual(rows, [{ type: "call" }, { type: "email" }]);
  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  assert.equal(contact?.status, "do_not_contact");
});

import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { activities, automationRules, changeLog, companies, contacts, tasks } from "@/db/schema";
import { ingestFormLead } from "@/lib/form-intake";

test("a failed callback leaves the submission retryable and automation sees the committed task once", async (t) => {
  const lead = { business: "Maple Plumbing", email: "maple@example.com" };
  const externalId = "form:maple";
  const title = "Call back website lead: Maple Plumbing";
  const seen: (number | null | undefined)[] = [];
  t.mock.method(globalThis, "fetch", async () => {
    const callback = await db.query.tasks.findFirst({ where: eq(tasks.title, title) });
    seen.push(callback?.contactId);
    return new Response();
  });
  const [rule] = await db.insert(automationRules).values({
    name: "New lead webhook",
    trigger: "contact_created",
    actions: JSON.stringify([{ kind: "webhook", url: "https://example.invalid/lead" }]),
  }).returning();
  t.after(async () => {
    await db.delete(automationRules).where(eq(automationRules.id, rule.id));
  });

  await db.$client.execute(`CREATE TRIGGER fail_callback BEFORE INSERT ON tasks
    BEGIN SELECT RAISE(ABORT, 'callback failure'); END`);
  try {
    await assert.rejects(ingestFormLead(lead, externalId), /insert into .tasks.|callback failure/i);
  } finally {
    await db.$client.execute("DROP TRIGGER fail_callback");
  }
  assert.equal(await db.query.companies.findFirst({ where: eq(companies.name, lead.business) }), undefined);
  assert.equal(await db.query.contacts.findFirst({ where: eq(contacts.email, lead.email) }), undefined);
  assert.equal(await db.query.activities.findFirst({ where: eq(activities.externalId, externalId) }), undefined);
  assert.equal(await db.query.changeLog.findFirst({ where: eq(changeLog.label, lead.business) }), undefined);
  assert.deepEqual(seen, []);

  const id = await ingestFormLead(lead, externalId);
  assert.ok(id);
  assert.equal(await ingestFormLead(lead, externalId), null);
  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, id) });
  const callbacks = await db.select().from(tasks).where(eq(tasks.contactId, id));
  assert.equal(callbacks.length, 1);
  assert.ok(callbacks[0].dueAt);
  assert.deepEqual(contact?.nextFollowUpAt, callbacks[0].dueAt);
  const activity = await db.query.activities.findFirst({ where: eq(activities.externalId, externalId) });
  assert.equal(activity?.contactId, id);
  assert.deepEqual(seen, [id]);
});

test("distinct submissions reuse a contact by email, phone or mobile and each get a callback", async () => {
  const [contact] = await db.insert(contacts).values({
    firstName: "Sam", email: "Sam@example.com", phone: "(704) 555-0101", mobile: "+1 704 555 0102",
  }).returning();

  assert.equal(await ingestFormLead({ email: " sam@example.com " }, "form:email"), contact.id);
  assert.equal(await ingestFormLead({ phone: "7045550101" }, "form:phone"), contact.id);
  assert.equal(await ingestFormLead({ phone: "704.555.0102" }, "form:api:mobile"), contact.id);
  assert.equal((await db.select().from(activities).where(eq(activities.contactId, contact.id))).length, 3);
  assert.equal((await db.select().from(tasks).where(eq(tasks.contactId, contact.id))).length, 3);
});

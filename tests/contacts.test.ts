import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, listMembers, lists } from "@/db/schema";
import { addContactsToList, deleteCompany } from "@/lib/actions";
import { importContacts } from "@/lib/import-action";

test("importContacts creates a contact and splits the full name", async () => {
  const email = "ada@example.com";
  const result = await importContacts([{ fullName: "Ada Lovelace", email }], {});

  assert.equal(result.created, 1);
  const rows = await db
    .select({ first: contacts.firstName, last: contacts.lastName })
    .from(contacts)
    .where(eq(contacts.email, email));
  assert.deepEqual(rows, [{ first: "Ada", last: "Lovelace" }]);
});

test("importContacts ignores blank cells on email matches and scores new tags with saved notes", async () => {
  const email = "office@example.com";
  const notes = "Google: 4.9 stars, 200 reviews";
  const [contact] = await db.insert(contacts).values({
    firstName: "Mina", lastName: "Lee", email, notes, status: "client", source: "Referral",
  }).returning();

  const result = await importContacts(
    [{ email, firstName: "  ", lastName: "", notes: " ", tags: "no-website" }],
    { updateExisting: true, defaultStatus: "lead", source: "New list" },
  );

  assert.equal(result.updated, 1);
  const [updated] = await db.select().from(contacts).where(eq(contacts.id, contact.id));
  assert.equal(updated.firstName, "Mina");
  assert.equal(updated.lastName, "Lee");
  assert.equal(updated.notes, notes);
  assert.equal(updated.status, "client");
  assert.equal(updated.source, "Referral");
  assert.equal(updated.tags, "no-website");
  assert.equal(updated.leadScore, 100);
});

test("importContacts keeps the name on a phone match and scores new notes with saved tags", async () => {
  const [contact] = await db.insert(contacts).values({
    firstName: "Sam", phone: "(704) 555-0101", tags: "broken-website",
  }).returning();
  const notes = "Google: 4.9 stars, 200 reviews";
  const result = await importContacts([{ phone: "7045550101", notes }], { updateExisting: true });

  assert.equal(result.updated, 1);
  const [updated] = await db.select().from(contacts).where(eq(contacts.id, contact.id));
  assert.equal(updated.firstName, "Sam");
  assert.equal(updated.tags, "broken-website");
  assert.equal(updated.notes, notes);
  assert.equal(updated.leadScore, 96);
});

test("importContacts uses fallback names for new contacts and accepts a supplied name on update", async () => {
  const email = "inbox@example.com";
  const phone = "7045550102";
  const result = await importContacts([{ email }, { phone }], { updateExisting: true });
  assert.equal(result.created, 2);
  const [byEmail] = await db.select().from(contacts).where(eq(contacts.email, email));
  const [byPhone] = await db.select().from(contacts).where(eq(contacts.phone, phone));
  assert.equal(byEmail.firstName, "inbox");
  assert.equal(byPhone.firstName, "Unknown");
  assert.equal(byPhone.leadScore, 0);

  await importContacts([{ phone, fullName: "Alex Kim" }], { updateExisting: true });
  const [updated] = await db.select().from(contacts).where(eq(contacts.id, byPhone.id));
  assert.equal(updated.firstName, "Alex");
  assert.equal(updated.lastName, "Kim");
  assert.equal(updated.leadScore, 10);
});

test("addContactsToList skips an existing member", async () => {
  const [list] = await db.insert(lists).values({ name: "Follow up" }).returning();
  const [contact] = await db.insert(contacts).values({ firstName: "Grace" }).returning();

  assert.equal(await addContactsToList(list.id, [contact.id]), 1);
  assert.equal(await addContactsToList(list.id, [contact.id]), 0);
  const rows = await db
    .select({ contactId: listMembers.contactId, position: listMembers.position })
    .from(listMembers)
    .where(eq(listMembers.listId, list.id));
  assert.deepEqual(rows, [{ contactId: contact.id, position: 1 }]);
});

test("deleteCompany preserves contact history and deletes company-only activities", async () => {
  const [company, other] = await db.insert(companies).values([{ name: "Acme" }, { name: "Orbit" }]).returning();
  const [contact] = await db.insert(contacts).values({ firstName: "Grace", companyId: company.id }).returning();
  const [call, note, email] = await db.insert(activities).values([
    { type: "call", contactId: contact.id, companyId: company.id, body: "Follow up Friday" },
    { type: "note", companyId: company.id },
    { type: "email", contactId: contact.id, companyId: other.id },
  ]).returning();

  await assert.rejects(deleteCompany(company.id), /NEXT_REDIRECT \/companies$/);

  assert.equal(await db.query.companies.findFirst({ where: eq(companies.id, company.id) }), undefined);
  const survivor = await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) });
  assert.equal(survivor?.companyId, null);
  const rows = await db.select().from(activities)
    .where(inArray(activities.id, [call.id, note.id, email.id]))
    .orderBy(activities.id);
  assert.deepEqual(rows, [{ ...call, companyId: null }, email]);
});

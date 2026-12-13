import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts, listMembers, lists } from "@/db/schema";
import { addContactsToList } from "@/lib/actions";
import { importContacts } from "@/lib/import-action";

test("importContacts adds a contact once when two CSV rows share an email", async () => {
  const [list] = await db.insert(lists).values({ name: "CSV import" }).returning();
  const email = "ada@example.com";

  const result = await importContacts([{ email }, { email }], { listId: list.id });

  assert.deepEqual(result, { created: 1, updated: 0, skipped: 1, addedToList: 1 });
  const rows = await db.select({ email: contacts.email }).from(listMembers)
    .innerJoin(contacts, eq(contacts.id, listMembers.contactId))
    .where(eq(listMembers.listId, list.id));
  assert.deepEqual(rows, [{ email }]);
});

test("addContactsToList counts only new members and preserves first-seen order", async () => {
  const [list] = await db.insert(lists).values({ name: "Follow up" }).returning();
  const [member, a, b] = await db.insert(contacts).values([
    { firstName: "Grace" }, { firstName: "Alex" }, { firstName: "Blair" },
  ]).returning();
  await addContactsToList(list.id, [member.id]);

  const ids = [b.id, member.id, a.id, b.id, member.id];
  assert.equal(await addContactsToList(list.id, ids), 2);
  assert.equal(await addContactsToList(list.id, ids), 0);
  const rows = await db
    .select({ contactId: listMembers.contactId, position: listMembers.position })
    .from(listMembers)
    .where(eq(listMembers.listId, list.id))
    .orderBy(listMembers.position);
  assert.deepEqual(rows, [
    { contactId: member.id, position: 1 },
    { contactId: b.id, position: 2 },
    { contactId: a.id, position: 3 },
  ]);
});

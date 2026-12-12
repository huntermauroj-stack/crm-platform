import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { contacts, listMembers, lists } from "@/db/schema";
import { addContactsToList } from "@/lib/actions";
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

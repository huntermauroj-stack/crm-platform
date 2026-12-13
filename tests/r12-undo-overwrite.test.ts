import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { changeLog, contacts, deals } from "@/db/schema";
import { undoChange } from "@/lib/change-actions";

function history(entity: "contact" | "deal", entityId: number) {
  return db.select().from(changeLog)
    .where(and(eq(changeLog.entity, entity), eq(changeLog.entityId, entityId)))
    .orderBy(changeLog.id);
}

test("undo preserves a later status and records a matching undo only once", async () => {
  const [contact] = await db.insert(contacts).values({ firstName: "Sam", status: "client" }).returning();
  const [change] = await db.insert(changeLog).values({
    entity: "contact", entityId: contact.id, field: "status", before: "prospect", after: "lead",
  }).returning();

  await undoChange(change.id);
  assert.deepEqual(await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) }), contact);
  assert.deepEqual(await history("contact", contact.id), [change]);

  await db.update(contacts).set({ status: "lead" }).where(eq(contacts.id, contact.id));
  await undoChange(change.id);
  const restored = await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) });
  assert.equal(restored?.status, "prospect");
  const entries = await history("contact", contact.id);
  assert.equal(entries.length, 2);
  assert.ok(entries[0].undoneAt);
  assert.equal(entries[1].field, "undo status");
  assert.equal(entries[1].before, "lead");
  assert.equal(entries[1].after, "prospect");

  await db.update(contacts).set({ status: "lead" }).where(eq(contacts.id, contact.id));
  await undoChange(change.id);
  assert.deepEqual(await history("contact", contact.id), entries);
  assert.equal((await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) }))?.status, "lead");
});

test("undo restores a deal stage only while it matches the logged stage", async () => {
  const [deal] = await db.insert(deals).values({ name: "Website", stage: "won" }).returning();
  const [change] = await db.insert(changeLog).values({
    entity: "deal", entityId: deal.id, field: "stage", before: "discovery", after: "proposal",
  }).returning();

  await undoChange(change.id);
  assert.deepEqual(await db.query.deals.findFirst({ where: eq(deals.id, deal.id) }), deal);
  assert.deepEqual(await history("deal", deal.id), [change]);

  await db.update(deals).set({ stage: "proposal" }).where(eq(deals.id, deal.id));
  await undoChange(change.id);
  const restored = await db.query.deals.findFirst({ where: eq(deals.id, deal.id) });
  assert.equal(restored?.stage, "discovery");
  assert.ok((await history("deal", deal.id))[0].undoneAt);
});

for (const { before, after, tags, expected } of [
  { before: "", after: "vip", tags: "vip", expected: null },
  { before: "local", after: "", tags: null, expected: "local" },
  { before: "local", after: "", tags: "", expected: "local" },
]) {
  test(`undo preserves later tags and restores matching tags stored as ${JSON.stringify(tags)}`, async () => {
    const [contact] = await db.insert(contacts).values({ firstName: "Ada", tags: "vip, local" }).returning();
    const [change] = await db.insert(changeLog).values({
      entity: "contact", entityId: contact.id, field: "tags", before, after,
    }).returning();

    await undoChange(change.id);
    assert.deepEqual(await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) }), contact);
    assert.deepEqual(await history("contact", contact.id), [change]);

    await db.update(contacts).set({ tags }).where(eq(contacts.id, contact.id));
    await undoChange(change.id);
    const restored = await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) });
    assert.equal(restored?.tags, expected);
    assert.ok((await history("contact", contact.id))[0].undoneAt);
  });
}

test("undo skips older entries without an after value and deleted records", async () => {
  const [contact] = await db.insert(contacts).values({ firstName: "Grace" }).returning();
  const [older, removed] = await db.insert(changeLog).values([
    { entity: "contact", entityId: contact.id, field: "tags", before: "vip" },
    { entity: "contact", entityId: contact.id, field: "status", before: "lead", after: "prospect" },
  ]).returning();

  await undoChange(older.id);
  assert.deepEqual(await db.query.contacts.findFirst({ where: eq(contacts.id, contact.id) }), contact);
  await db.delete(contacts).where(eq(contacts.id, contact.id));
  await undoChange(removed.id);
  assert.deepEqual(await history("contact", contact.id), [older, removed]);
});

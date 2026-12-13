import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { db } from "@/db";
import { automationRules, changeLog, contacts } from "@/db/schema";
import { setContactsStatus } from "@/lib/actions";

test("bulk status logs each change and its automation in selection order across batches", async () => {
  const [ada, ben, same, sam] = await db.insert(contacts).values([
    { firstName: "Ada", lastName: "Lee" },
    { firstName: "Ben", status: "past_client" },
    { firstName: "Jo", status: "lead", updatedAt: new Date(0) },
    { firstName: "Sam" },
  ]).returning();
  await db.insert(automationRules).values({
    name: "Promote leads",
    trigger: "contact_status",
    triggerValue: "lead",
    onlyStatus: "lead",
    actions: JSON.stringify([{ kind: "status", status: "opportunity" }]),
  });

  const missing = Array.from({ length: 500 }, (_, i) => sam.id + i + 1);
  await setContactsStatus([ben.id, same.id, ada.id, ...missing, ben.id, sam.id], "lead");

  const rows = await db.select().from(contacts).orderBy(contacts.id);
  assert.deepEqual(rows.map((row) => row.status), ["opportunity", "opportunity", "lead", "opportunity"]);
  assert.ok(rows[2].updatedAt > same.updatedAt);
  const log = await db.select().from(changeLog).orderBy(changeLog.id);
  assert.deepEqual(log.map((c) => [c.entityId, c.label, c.actor, c.field, c.before, c.after]), [
    [ben.id, "Ben", "you", "status", "past_client", "lead"],
    [ben.id, "Ben", "automation", "status", "lead", "opportunity"],
    [ada.id, "Ada Lee", "you", "status", "prospect", "lead"],
    [ada.id, "Ada Lee", "automation", "status", "lead", "opportunity"],
    [sam.id, "Sam", "you", "status", "prospect", "lead"],
    [sam.id, "Sam", "automation", "status", "lead", "opportunity"],
  ]);
});

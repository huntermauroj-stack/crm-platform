import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { changeLog, payments, subscriptions } from "@/db/schema";
import { deleteSubscription } from "@/lib/billing-actions";

test("deleteSubscription deletes a billing row with no payments", async () => {
  const [s] = await db.insert(subscriptions).values({ name: "Unused plan", amount: 100 }).returning();

  await deleteSubscription(s.id);

  assert.equal(await db.query.subscriptions.findFirst({ where: eq(subscriptions.id, s.id) }), undefined);
});

for (const kind of ["payment", "late_fee", "extra"] as const) {
  test(`deleteSubscription cancels and logs the change while preserving a ${kind} row`, async () => {
    const [s] = await db.insert(subscriptions).values({ name: "Client plan", amount: 100 }).returning();
    const [payment] = await db.insert(payments).values({ subscriptionId: s.id, amount: 25, kind }).returning();

    await deleteSubscription(s.id);

    const kept = await db.query.subscriptions.findFirst({ where: eq(subscriptions.id, s.id) });
    assert.equal(kept?.status, "cancelled");
    assert.deepEqual(await db.select().from(payments).where(eq(payments.subscriptionId, s.id)), [payment]);
    const changes = await db
      .select({ field: changeLog.field, before: changeLog.before, after: changeLog.after })
      .from(changeLog)
      .where(and(eq(changeLog.entity, "invoice"), eq(changeLog.entityId, s.id)));
    assert.deepEqual(changes, [{ field: "status", before: "active", after: "cancelled" }]);
  });
}

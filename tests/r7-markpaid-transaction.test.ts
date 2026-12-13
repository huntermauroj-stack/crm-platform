import "./setup";
import assert from "node:assert/strict";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { changeLog, payments, subscriptions } from "@/db/schema";
import { markPaid } from "@/lib/billing-actions";
import { BUYOUT, LATE_FEE } from "@/lib/billing-defs";

async function assertForeignKeysEnforced() {
  await assert.rejects(
    db.$client.execute("INSERT INTO payments (subscription_id, amount) VALUES (-1, 1)"),
    /FOREIGN KEY constraint failed/i,
  );
}

for (const interval of ["monthly", "one_time"] as const) {
  test(`markPaid rolls back a failed ${interval} update and records the payment once on retry`, async (t) => {
    const [s] = await db.insert(subscriptions).values({
      name: "Client plan", plan: interval === "monthly" ? "care" : "own_it", interval,
      amount: BUYOUT, nextDueAt: new Date(2026, 0, 31), notes: "Existing note",
    }).returning();
    const subscription = () => db.query.subscriptions.findFirst({ where: eq(subscriptions.id, s.id) });
    const history = () => db.select({ kind: payments.kind, amount: payments.amount }).from(payments)
      .where(eq(payments.subscriptionId, s.id)).orderBy(payments.id);
    const changes = () => db.select().from(changeLog)
      .where(and(eq(changeLog.entity, "invoice"), eq(changeLog.entityId, s.id), eq(changeLog.field, "payment")));

    await assertForeignKeysEnforced();
    // Keep this connection busy so markPaid has to borrow another one.
    const held = await db.$client.transaction("deferred");
    t.after(() => held.close());

    await db.$client.execute(`
      CREATE TRIGGER fail_subscription_update AFTER UPDATE ON subscriptions
      BEGIN SELECT RAISE(ABORT, 'forced subscription failure'); END
    `);
    try {
      await assert.rejects(markPaid(s.id, true), (err: unknown) =>
        err instanceof Error && err.cause instanceof Error && err.cause.message.includes("forced subscription failure"));
    } finally {
      await db.$client.execute("DROP TRIGGER fail_subscription_update");
    }

    await assertForeignKeysEnforced();
    assert.deepEqual(await subscription(), s);
    assert.deepEqual(await history(), []);
    assert.deepEqual(await changes(), []);

    await markPaid(s.id, true);

    await assertForeignKeysEnforced();
    assert.deepEqual(await history(), [{ kind: "payment", amount: BUYOUT }, { kind: "late_fee", amount: LATE_FEE }]);
    assert.equal((await changes()).length, 1);
    const updated = await subscription();
    assert.ok(updated);
    if (interval === "monthly") {
      assert.equal(updated.status, "active");
      assert.deepEqual(updated.nextDueAt, new Date(2026, 1, 28));
      assert.match(updated.notes ?? "", /^Existing note\nBuyout reached /);
    } else {
      assert.equal(updated.status, "paid_off");
      assert.equal(updated.nextDueAt, null);
      assert.equal(updated.notes, s.notes);
    }
  });
}

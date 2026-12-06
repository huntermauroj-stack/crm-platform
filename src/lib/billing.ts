import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { payments, subscriptions } from "@/db/schema";

export { PLAN_INFO, BUYOUT, LATE_FEE, LATE_AFTER_DAYS, HOURLY_RATE } from "./billing-defs";

/** Monthly recurring revenue from active monthly plans. */
export async function currentMrr(): Promise<number> {
  const [r] = await db
    .select({ v: sql<number>`coalesce(sum(${subscriptions.amount}), 0)` })
    .from(subscriptions)
    .where(and(eq(subscriptions.status, "active"), eq(subscriptions.interval, "monthly")));
  return r?.v ?? 0;
}

/** Total paid toward each subscription (payments only, not late fees or extra work). */
export async function paidBySubscription(): Promise<Map<number, number>> {
  const rows = await db
    .select({ id: payments.subscriptionId, v: sql<number>`sum(${payments.amount})` })
    .from(payments)
    .where(eq(payments.kind, "payment"))
    .groupBy(payments.subscriptionId);
  return new Map(rows.filter((r) => r.id != null).map((r) => [r.id as number, r.v]));
}

export function addMonth(d: Date) {
  const n = new Date(d);
  const day = n.getDate();
  n.setMonth(n.getMonth() + 1);
  if (n.getDate() < day) n.setDate(0); // Jan 31 -> Feb 28
  return n;
}

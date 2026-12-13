"use server";

import { and, eq, notExists, notInArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { companies, contacts, deals, payments, PLANS, SUB_STATUSES, subscriptions, type Plan, type SubStatus } from "@/db/schema";
import { addMonth } from "./billing";
import { BUYOUT, LATE_FEE, PLAN_INFO } from "./billing-defs";
import { logChange } from "./change-log";
import { parseDateInput } from "./format";

function refresh() {
  revalidatePath("/", "layout");
}
function str(fd: FormData, k: string) {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export async function saveSubscription(id: number | null, fd: FormData) {
  const plan = (PLANS.includes(str(fd, "plan") as Plan) ? str(fd, "plan") : "care") as Plan;
  const amount = Number((str(fd, "amount") ?? "").replace(/[$,]/g, "")) || PLAN_INFO[plan].amount;
  const status = (SUB_STATUSES.includes(str(fd, "status") as SubStatus) ? str(fd, "status") : "active") as SubStatus;
  const contactId = Number(str(fd, "contactId")) || null;
  const contact = contactId ? await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }) : null;
  const startedAt = parseDateInput(fd.get("startedAt")) ?? new Date();
  const values = {
    name: str(fd, "name") ?? "Client",
    plan,
    amount,
    interval: PLAN_INFO[plan].interval,
    status,
    contactId: contact?.id ?? null,
    companyId: contact?.companyId ?? null,
    startedAt,
    nextDueAt: parseDateInput(fd.get("nextDueAt")) ?? startedAt,
    paymentLink: str(fd, "paymentLink"),
    notes: str(fd, "notes"),
    updatedAt: new Date(),
  };
  if (id) await db.update(subscriptions).set(values).where(eq(subscriptions.id, id));
  else {
    const [r] = await db.insert(subscriptions).values(values).returning({ id: subscriptions.id });
    await logChange({ entity: "invoice", entityId: r.id, label: values.name, field: "created", after: `${PLAN_INFO[plan].label} $${amount}` });
  }
  refresh();
}

/** Records a payment and moves the next due date forward a month (or marks a one-time plan paid). */
export async function markPaid(id: number, withLateFee = false) {
  const subscription = await db.transaction(async (tx) => {
    const s = await tx.query.subscriptions.findFirst({ where: eq(subscriptions.id, id) });
    if (!s) return;
    await tx.insert(payments).values({ subscriptionId: id, amount: s.amount, kind: "payment" });
    if (withLateFee) await tx.insert(payments).values({ subscriptionId: id, amount: LATE_FEE, kind: "late_fee", note: "Late fee (10+ days)" });
    const patch: Partial<typeof subscriptions.$inferInsert> = { updatedAt: new Date() };
    if (s.interval === "one_time") {
      patch.status = "paid_off";
      patch.nextDueAt = null;
    } else {
      patch.nextDueAt = addMonth(s.nextDueAt ?? new Date());
      const [{ paid }] = await tx
        .select({ paid: sql<number>`coalesce(sum(${payments.amount}),0)` })
        .from(payments)
        .where(and(eq(payments.subscriptionId, id), eq(payments.kind, "payment")));
      if (paid >= BUYOUT && !s.notes?.includes("Buyout reached"))
        patch.notes = [s.notes, `Buyout reached ${new Date().toLocaleDateString()}: the site is theirs if they cancel.`].filter(Boolean).join("\n");
    }
    await tx.update(subscriptions).set(patch).where(eq(subscriptions.id, id));
    return s;
  });
  if (!subscription) return;
  await logChange({ entity: "invoice", entityId: id, label: subscription.name, field: "payment", after: `$${subscription.amount}${withLateFee ? ` + $${LATE_FEE} late fee` : ""}` });
  refresh();
}

export async function deletePayment(id: number) {
  await db.delete(payments).where(eq(payments.id, id));
  refresh();
}

export async function setSubscriptionStatus(id: number, status: SubStatus) {
  const s = await db.query.subscriptions.findFirst({ where: eq(subscriptions.id, id) });
  if (!s || !SUB_STATUSES.includes(status)) return;
  await db.update(subscriptions).set({ status, updatedAt: new Date() }).where(eq(subscriptions.id, id));
  await logChange({ entity: "invoice", entityId: id, label: s.name, field: "status", before: s.status, after: status });
  refresh();
}

export async function deleteSubscription(id: number) {
  // Check in the DELETE itself so a new payment cannot be lost to the cascade.
  const history = db.select({ id: payments.id }).from(payments).where(eq(payments.subscriptionId, id));
  const [deleted] = await db
    .delete(subscriptions)
    .where(and(eq(subscriptions.id, id), notExists(history)))
    .returning({ id: subscriptions.id });
  if (!deleted) return setSubscriptionStatus(id, "cancelled");
  refresh();
}

/** Creates a billing row for every won deal that doesn't have one yet, guessing the plan from the deal. */
export async function importWonDeals() {
  const have = (await db.select({ d: subscriptions.dealId }).from(subscriptions)).map((r) => r.d).filter((d): d is number => d != null);
  const won = await db
    .select({ d: deals, company: companies.name })
    .from(deals)
    .leftJoin(companies, eq(companies.id, deals.companyId))
    .where(and(eq(deals.stage, "won"), have.length ? notInArray(deals.id, have) : undefined));
  for (const { d, company } of won) {
    const svc = `${d.service ?? ""} ${d.name}`.toLowerCase();
    const plan: Plan =
      d.billing === "one_time" || /own it/.test(svc)
        ? "own_it"
        : /plus/.test(svc) || d.value === 250
          ? "care_plus"
          : /visib|aeo/.test(svc)
            ? "ai_visibility"
            : "care";
    await db.insert(subscriptions).values({
      name: company ?? d.name,
      contactId: d.contactId,
      companyId: d.companyId,
      dealId: d.id,
      plan,
      amount: d.value || PLAN_INFO[plan].amount,
      interval: PLAN_INFO[plan].interval,
      startedAt: d.updatedAt,
      nextDueAt: new Date(),
    });
  }
  refresh();
}

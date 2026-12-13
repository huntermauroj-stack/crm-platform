import Link from "next/link";
import { desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts, payments, PLANS, subscriptions } from "@/db/schema";
import { currentMrr, paidBySubscription } from "@/lib/billing";
import { BUYOUT, LATE_AFTER_DAYS, LATE_FEE, PLAN_INFO } from "@/lib/billing-defs";
import { importWonDeals, markPaid, saveSubscription, setSubscriptionStatus } from "@/lib/billing-actions";
import { DeleteSubscriptionButton } from "@/components/delete-subscription-button";
import { Badge, Button, Card, cx, Empty, Field, Input, PageHeader, Select, Stat } from "@/components/ui";
import { addDays, date, fullName, money, toDateInput } from "@/lib/format";

export const metadata = { title: "Billing" };
export const dynamic = "force-dynamic";

const STATUS_COLORS: Record<string, string> = {
  active: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  paused: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
  cancelled: "bg-ink-800 text-zinc-400 ring-ink-600",
  paid_off: "bg-sky-500/10 text-sky-300 ring-sky-500/30",
};

export default async function BillingPage() {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [subs, mrr, paid, people, recent, [{ collected }]] = await Promise.all([
    db
      .select({
        s: subscriptions,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        hasPayments: sql<number>`exists(select 1 from ${payments} where ${payments.subscriptionId} = ${subscriptions.id})`,
      })
      .from(subscriptions)
      .leftJoin(contacts, eq(contacts.id, subscriptions.contactId))
      .orderBy(sql`case ${subscriptions.status} when 'active' then 0 when 'paused' then 1 else 2 end`, subscriptions.nextDueAt),
    currentMrr(),
    paidBySubscription(),
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(contacts)
      .where(inArray(contacts.status, ["client", "opportunity", "past_client"]))
      .orderBy(contacts.firstName),
    db
      .select({ p: payments, name: subscriptions.name })
      .from(payments)
      .leftJoin(subscriptions, eq(subscriptions.id, payments.subscriptionId))
      .orderBy(desc(payments.paidAt))
      .limit(15),
    db
      .select({ collected: sql<number>`coalesce(sum(${payments.amount}), 0)` })
      .from(payments)
      .where(gte(payments.paidAt, monthStart)),
  ]);
  const lateCutoff = addDays(now, -LATE_AFTER_DAYS);
  const active = subs.filter((x) => x.s.status === "active");
  const overdue = active.filter((x) => x.s.nextDueAt && x.s.nextDueAt < now);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Billing"
        subtitle="Every client's plan, what's due, and what's late. Stripe still takes the money; this keeps track of it."
        actions={
          <form action={importWonDeals}>
            <Button size="sm" title="Creates a billing row for every won deal that doesn't have one yet">
              Add won deals
            </Button>
          </form>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Monthly recurring" value={money(mrr)} hint={`${active.filter((x) => x.s.interval === "monthly").length} active plans`} />
        <Stat label="Yearly run rate" value={money(mrr * 12)} />
        <Stat label="Collected this month" value={money(collected)} hint="from payments you marked paid" />
        <Stat label="Overdue" value={overdue.length} hint={overdue.length ? money(overdue.reduce((a, x) => a + x.s.amount, 0)) : "all caught up"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Clients and plans" className="overflow-hidden lg:col-span-2">
          {subs.length ? (
            <ul className="divide-y divide-ink-700">
              {subs.map(({ s, firstName, lastName, hasPayments }) => {
                const info = PLAN_INFO[s.plan];
                const isLate = s.status === "active" && s.nextDueAt != null && s.nextDueAt < lateCutoff;
                const isDue = s.status === "active" && s.nextDueAt != null && s.nextDueAt < now;
                const paidSoFar = paid.get(s.id) ?? 0;
                const buyoutLeft = Math.max(0, BUYOUT - paidSoFar);
                return (
                  <li key={s.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-white">{s.name}</span>
                          <Badge>{info.label}</Badge>
                          <Badge className={STATUS_COLORS[s.status]}>{s.status.replace("_", " ")}</Badge>
                          {isLate ? (
                            <Badge className="bg-rose-500/10 text-rose-300 ring-rose-500/30">Late: ${LATE_FEE} fee applies</Badge>
                          ) : isDue ? (
                            <Badge className="bg-amber-500/10 text-amber-300 ring-amber-500/30">Due</Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {money(s.amount)}
                          {s.interval === "monthly" ? "/mo" : " one-time"}
                          {s.nextDueAt && s.status === "active" && ` · next due ${date(s.nextDueAt)}`}
                          {s.contactId && firstName && (
                            <>
                              {" · "}
                              <Link href={`/contacts/${s.contactId}`} className="hover:text-accent-300">
                                {fullName({ firstName, lastName })}
                              </Link>
                            </>
                          )}
                        </p>
                        {s.interval === "monthly" && (
                          <p className="mt-0.5 text-xs text-zinc-500">
                            Paid so far {money(paidSoFar)} ·{" "}
                            {buyoutLeft === 0 ? <span className="text-sky-300">buyout reached: site is theirs if they cancel</span> : `keep-the-site buyout today ${money(buyoutLeft)}`}
                          </p>
                        )}
                        {s.notes && <p className="mt-1 whitespace-pre-line text-xs text-zinc-500">{s.notes}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {s.paymentLink && (
                          <a href={s.paymentLink} target="_blank" rel="noreferrer" className="px-2 text-xs text-accent-300 hover:underline">
                            Payment link
                          </a>
                        )}
                        {s.status === "active" && (
                          <form action={markPaid.bind(null, s.id, isLate)}>
                            <Button size="sm" variant="success" title={isLate ? `Records the payment plus the $${LATE_FEE} late fee` : "Records the payment"}>
                              {isLate ? `Paid + $${LATE_FEE} fee` : "Mark paid"}
                            </Button>
                          </form>
                        )}
                        {s.status === "active" ? (
                          <form action={setSubscriptionStatus.bind(null, s.id, "cancelled")}>
                            <Button size="sm" variant="ghost">
                              Cancel
                            </Button>
                          </form>
                        ) : (
                          <form action={setSubscriptionStatus.bind(null, s.id, "active")}>
                            <Button size="sm" variant="ghost">
                              Reactivate
                            </Button>
                          </form>
                        )}
                        <DeleteSubscriptionButton id={s.id} name={s.name} hasPayments={!!hasPayments} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No clients on a plan yet">Add one on the right, or press Add won deals to pull them from the pipeline.</Empty>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Add a client plan">
            <form action={saveSubscription.bind(null, null)} className="space-y-3 p-4">
              <Field label="Business name">
                <Input name="name" required placeholder="e.g. Smith Plumbing" />
              </Field>
              <Field label="Contact">
                <Select name="contactId" defaultValue="">
                  <option value="">None</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {fullName(p)}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Plan">
                  <Select name="plan" defaultValue="care">
                    {PLANS.map((p) => (
                      <option key={p} value={p}>
                        {PLAN_INFO[p].label}
                        {PLAN_INFO[p].amount ? ` ($${PLAN_INFO[p].amount})` : ""}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Amount (blank = plan price)">
                  <Input name="amount" inputMode="decimal" placeholder="$" />
                </Field>
                <Field label="Started">
                  <Input name="startedAt" type="date" defaultValue={toDateInput(now)} />
                </Field>
                <Field label="Next due">
                  <Input name="nextDueAt" type="date" defaultValue={toDateInput(now)} />
                </Field>
              </div>
              <Field label="Stripe payment link">
                <Input name="paymentLink" placeholder="https://buy.stripe.com/…" />
              </Field>
              <Button variant="primary">Add plan</Button>
            </form>
          </Card>

          <Card title="Recent payments">
            {recent.length ? (
              <ul className="divide-y divide-ink-700 text-sm">
                {recent.map(({ p, name }) => (
                  <li key={p.id} className="flex justify-between gap-2 px-4 py-2">
                    <span className="truncate text-zinc-300">
                      {name ?? "—"}
                      {p.kind !== "payment" && <span className="text-zinc-500"> · {p.kind.replace("_", " ")}</span>}
                    </span>
                    <span className={cx("tabular-nums", p.kind === "late_fee" ? "text-amber-300" : "text-emerald-300")}>
                      {money(p.amount)} <span className="text-xs text-zinc-500">{date(p.paidAt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No payments yet" />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { db } from "@/db";
import { contacts, subscriptions, timeEntries } from "@/db/schema";
import { HOURLY_RATE, PLAN_INFO } from "@/lib/billing-defs";
import { addTime, removeTime } from "@/lib/time-actions";
import { Badge, Button, Card, cx, Empty, Field, Input, PageHeader, Select, Stat } from "@/components/ui";
import { date, fullName, money, toDateInput } from "@/lib/format";

export const metadata = { title: "Time" };
export const dynamic = "force-dynamic";

const fmt = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ""}`.trim() : `${m}m`);

export default async function TimePage({ searchParams }: PageProps<"/time">) {
  const sp = await searchParams;
  const now = new Date();
  const offset = Math.min(0, Number(sp.month) || 0); // 0 = this month, -1 = last month
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const [entries, subs, people] = await Promise.all([
    db
      .select({ t: timeEntries, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(timeEntries)
      .leftJoin(contacts, eq(contacts.id, timeEntries.contactId))
      .where(and(gte(timeEntries.workedAt, start), lt(timeEntries.workedAt, end)))
      .orderBy(desc(timeEntries.workedAt), desc(timeEntries.id)),
    db.select().from(subscriptions).where(eq(subscriptions.status, "active")),
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(contacts)
      .where(inArray(contacts.status, ["client", "opportunity", "past_client"]))
      .orderBy(contacts.firstName),
  ]);

  const byClient = new Map<number, { name: string; minutes: number }>();
  for (const { t, firstName, lastName } of entries) {
    if (!t.contactId) continue;
    const cur = byClient.get(t.contactId) ?? { name: firstName ? fullName({ firstName, lastName }) : "—", minutes: 0 };
    cur.minutes += t.minutes;
    byClient.set(t.contactId, cur);
  }
  const rows = [...byClient.entries()].map(([contactId, v]) => {
    const sub = subs.find((s) => s.contactId === contactId);
    const included = sub ? PLAN_INFO[sub.plan].includedMinutes : 0;
    const over = Math.max(0, v.minutes - included);
    return { contactId, ...v, sub, included, over, bill: Math.ceil(over / 15) * 15 * (HOURLY_RATE / 60) };
  });
  const totalMin = entries.reduce((a, e) => a + e.t.minutes, 0);
  const billable = rows.reduce((a, r) => a + r.bill, 0);
  const monthName = start.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Time"
        subtitle={`Edit time for each client against their plan's included hours (Care 1 hr, Care Plus 2 hrs). Anything over is $${HOURLY_RATE}/hr, rounded up to 15 minutes.`}
        actions={
          <div className="flex gap-1">
            <Link href={`/time?month=${offset - 1}`} className="rounded-lg px-2 py-1 text-sm text-zinc-400 hover:bg-ink-800">
              ←
            </Link>
            <span className="px-2 py-1 text-sm text-zinc-200">{monthName}</span>
            {offset < 0 && (
              <Link href={`/time?month=${offset + 1}`} className="rounded-lg px-2 py-1 text-sm text-zinc-400 hover:bg-ink-800">
                →
              </Link>
            )}
          </div>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Time logged" value={fmt(totalMin)} />
        <Stat label="Clients worked on" value={rows.length} />
        <Stat label="Billable over plan" value={money(billable)} hint={billable ? "add to their next invoice" : "all inside plan hours"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="By client">
            {rows.length ? (
              <ul className="divide-y divide-ink-700">
                {rows.map((r) => {
                  const pct = r.included ? Math.min(100, (r.minutes / r.included) * 100) : 100;
                  return (
                    <li key={r.contactId} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <Link href={`/contacts/${r.contactId}`} className="font-medium text-white hover:text-accent-300">
                          {r.name}
                        </Link>
                        <span className="text-zinc-400">
                          {fmt(r.minutes)} of {r.included ? fmt(r.included) : "no included time"}
                          {r.sub && <Badge className="ml-2">{PLAN_INFO[r.sub.plan].label}</Badge>}
                          {r.over > 0 && <Badge className="ml-2 bg-amber-500/10 text-amber-300 ring-amber-500/30">{money(r.bill)} over</Badge>}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-ink-800">
                        <div className={cx("h-1.5 rounded-full", r.over ? "bg-amber-400" : "bg-gradient-to-r from-accent-500 to-fuchsia-500")} style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty title="No time logged this month" />
            )}
          </Card>
          <Card title="Entries">
            {entries.length ? (
              <ul className="divide-y divide-ink-700 text-sm">
                {entries.map(({ t, firstName, lastName }) => (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-2">
                    <span className="w-20 shrink-0 text-xs text-zinc-500">{date(t.workedAt)}</span>
                    <span className="w-14 shrink-0 tabular-nums text-zinc-200">{fmt(t.minutes)}</span>
                    <span className="min-w-0 flex-1 truncate text-zinc-400">
                      <span className="text-zinc-200">{firstName ? fullName({ firstName, lastName }) : "—"}</span>
                      {t.note && ` · ${t.note}`}
                    </span>
                    <form action={removeTime.bind(null, t.id)}>
                      <button className="text-xs text-zinc-600 hover:text-rose-300">✕</button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing yet" />
            )}
          </Card>
        </div>
        <Card title="Log time" className="h-fit">
          <form action={addTime} className="space-y-3 p-4">
            <Field label="Client">
              <Select name="contactId" required defaultValue="">
                <option value="">Pick a client</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Hours">
                <Input name="hours" type="number" min={0} step={1} defaultValue={0} />
              </Field>
              <Field label="Minutes">
                <Input name="minutes" type="number" min={0} step={5} defaultValue={30} />
              </Field>
              <Field label="Date">
                <Input name="workedAt" type="date" defaultValue={toDateInput(now)} />
              </Field>
            </div>
            <Field label="What you did">
              <Input name="note" placeholder="e.g. Updated hours and added new photos" />
            </Field>
            <Button variant="primary">Log time</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Card, cx, Empty, PageHeader, Stat } from "@/components/ui";
import { money } from "@/lib/format";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

type Row = { key: string | null; dials: number; talks: number; meetings: number };

const TALK = `('connected','meeting_booked','not_interested','call_back')`;
function secondsAgo(sec: number) {
  return Math.floor(Date.now() / 1000) - sec;
}
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

function Breakdown({ title, rows, empty }: { title: string; rows: Row[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.dials));
  return (
    <Card title={title}>
      {rows.length ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-zinc-500">
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-2 py-2 text-right font-medium">Dials</th>
              <th className="px-2 py-2 text-right font-medium">Talked</th>
              <th className="px-2 py-2 text-right font-medium">Meetings</th>
              <th className="px-4 py-2 text-right font-medium">Dial → meeting</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-700">
            {rows.map((r) => (
              <tr key={r.key ?? "—"}>
                <td className="px-4 py-2">
                  <div className="text-zinc-200">{r.key || "Unknown"}</div>
                  <div className="mt-1 h-1 rounded-full bg-ink-800">
                    <div className="h-1 rounded-full bg-gradient-to-r from-accent-500 to-fuchsia-500" style={{ width: `${(r.dials / max) * 100}%` }} />
                  </div>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-zinc-300">{r.dials}</td>
                <td className="px-2 py-2 text-right tabular-nums text-zinc-300">{r.talks}</td>
                <td className="px-2 py-2 text-right tabular-nums text-zinc-100">{r.meetings}</td>
                <td className={cx("px-4 py-2 text-right tabular-nums", r.meetings ? "text-emerald-300" : "text-zinc-500")}>{pct(r.meetings, r.dials)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty title={empty} />
      )}
    </Card>
  );
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const sp = await searchParams;
  const days = [30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const since = secondsAgo(days * 86_400);

  const calls = (groupBy: string, join = "") =>
    db.all<Row>(
      sql.raw(`
      select ${groupBy} as key, count(*) as dials,
        sum(case when a.outcome in ${TALK} then 1 else 0 end) as talks,
        sum(case when a.outcome = 'meeting_booked' then 1 else 0 end) as meetings
      from activities a
      left join contacts c on c.id = a.contact_id
      left join companies co on co.id = c.company_id
      ${join}
      where a.type = 'call' and a.occurred_at >= ${since}
      group by key order by dials desc limit 15`),
    );

  const [totals, byTown, byTrade, byHour, byDay, won, emails] = await Promise.all([
    calls("'all'"),
    calls(`trim(coalesce(nullif(c.location, ''), co.location))`),
    calls(`coalesce(nullif(co.industry, ''), 'Unknown')`),
    db.all<Row>(
      sql.raw(`
      select cast(strftime('%H', a.occurred_at, 'unixepoch', 'localtime') as integer) as key, count(*) as dials,
        sum(case when a.outcome in ${TALK} then 1 else 0 end) as talks,
        sum(case when a.outcome = 'meeting_booked' then 1 else 0 end) as meetings
      from activities a where a.type = 'call' and a.occurred_at >= ${since}
      group by key order by key`),
    ),
    db.all<Row>(
      sql.raw(`
      select strftime('%w', a.occurred_at, 'unixepoch', 'localtime') as key, count(*) as dials,
        sum(case when a.outcome in ${TALK} then 1 else 0 end) as talks,
        sum(case when a.outcome = 'meeting_booked' then 1 else 0 end) as meetings
      from activities a where a.type = 'call' and a.occurred_at >= ${since}
      group by key order by key`),
    ),
    db.all<{ n: number; v: number }>(
      sql.raw(`select count(*) as n, coalesce(sum(case when billing = 'monthly' then value * 12 else value end), 0) as v
        from deals where stage = 'won' and updated_at >= ${since}`),
    ),
    db.all<{ sent: number; replied: number }>(
      sql.raw(`
      select count(distinct s.contact_id) as sent,
        count(distinct case when exists (select 1 from activities r where r.contact_id = s.contact_id and r.type = 'email'
          and r.subject like 'Received%' and r.occurred_at > s.occurred_at) then s.contact_id end) as replied
      from activities s where s.type = 'email' and s.subject like 'Sent%' and s.occurred_at >= ${since}`),
    ),
  ]);

  const t = totals[0] ?? { dials: 0, talks: 0, meetings: 0 };
  const w = won[0] ?? { n: 0, v: 0 };
  const e = emails[0] ?? { sent: 0, replied: 0 };
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Reports"
        subtitle="What's working: which towns, trades and times turn dials into meetings."
        actions={
          <div className="flex gap-1">
            {[30, 90, 365].map((d) => (
              <Link
                key={d}
                href={`/reports?days=${d}`}
                className={cx("rounded-full px-3 py-1 text-xs ring-1 ring-inset", d === days ? "bg-accent-500/15 text-accent-200 ring-accent-500/40" : "bg-ink-850 text-zinc-400 ring-ink-600")}
              >
                {d === 365 ? "Year" : `${d} days`}
              </Link>
            ))}
          </div>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Dials" value={t.dials} />
        <Stat label="Conversations" value={t.talks} hint={`${pct(t.talks, t.dials)} of dials`} />
        <Stat label="Meetings booked" value={t.meetings} hint={`${pct(t.meetings, t.talks)} of conversations`} />
        <Stat label="Deals won" value={w.n} hint={w.v ? `${money(w.v)} first-year value` : undefined} />
        <Stat label="Email reply rate" value={pct(e.replied, e.sent)} hint={`${e.replied} of ${e.sent} people`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Breakdown title="By town" rows={byTown} empty="No calls in this period" />
        <Breakdown title="By trade" rows={byTrade} empty="No calls in this period" />
        <Breakdown title="By hour of day" rows={byHour.map((r) => ({ ...r, key: hourLabel(Number(r.key)) }))} empty="No calls in this period" />
        <Breakdown title="By day of week" rows={byDay.map((r) => ({ ...r, key: DAYS[Number(r.key)] }))} empty="No calls in this period" />
      </div>
    </div>
  );
}

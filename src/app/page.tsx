import Link from "next/link";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, contacts, deals, DEAL_STAGES, lists, listMembers, recordings, tasks } from "@/db/schema";
import { Badge } from "@/components/ui";
import { TaskRow } from "@/components/task-row";
import { Arrow, DeptDot, LiveDot, Panel, PillLink } from "@/components/os/bits";
import { dueTasks } from "@/lib/task-queries";
import { addDays, endOfToday, fullName, money, startOfToday } from "@/lib/format";
import { readConfig } from "@/lib/config";
import { currentMrr } from "@/lib/billing";
import { saveCallGoal } from "@/lib/settings-actions";
import { decideApproval, setStopAll } from "@/lib/agent-actions";
import { pauseState, recentActivity, waitingApprovals } from "@/lib/agent-feed";
import { deptColor, GATE_LABELS } from "@/lib/departments";
import { DEPARTMENTS } from "@/db/schema";
import { ACTIVITY_LABELS, OUTCOME_COLORS, OUTCOME_LABELS, STAGE_LABELS } from "@/lib/labels";

function clock(d: Date) {
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function when(d: Date) {
  const today = startOfToday();
  if (d >= today) return clock(d);
  if (d >= addDays(today, -1)) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default async function Dashboard() {
  const today = startOfToday();
  const tonight = endOfToday();

  const [due, callsToday, pipeline, clientCount, toReview, callLists, meetings, okList, feed, recent, mrr] = await Promise.all([
    dueTasks(),
    db
      .select({ outcome: activities.outcome, n: sql<number>`count(*)` })
      .from(activities)
      .where(and(eq(activities.type, "call"), gte(activities.occurredAt, today)))
      .groupBy(activities.outcome),
    db
      .select({ stage: deals.stage, n: sql<number>`count(*)`, total: sql<number>`coalesce(sum(${deals.value}),0)` })
      .from(deals)
      .groupBy(deals.stage),
    db.select({ n: sql<number>`count(*)` }).from(contacts).where(eq(contacts.status, "client")),
    db
      .select({ id: recordings.id, fileName: recordings.fileName })
      .from(recordings)
      .where(and(inArray(recordings.status, ["done", "transcribed"]), isNull(recordings.analysisAppliedAt)))
      .limit(5),
    db
      .select({
        id: lists.id,
        name: lists.name,
        remaining: sql<number>`sum(case when ${listMembers.done} = 0 then 1 else 0 end)`,
      })
      .from(lists)
      .leftJoin(listMembers, eq(listMembers.listId, lists.id))
      .groupBy(lists.id)
      .orderBy(desc(lists.createdAt))
      .limit(6),
    db
      .select({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, contactId: tasks.contactId, notes: tasks.notes })
      .from(tasks)
      .where(and(eq(tasks.type, "meeting"), isNull(tasks.completedAt), gte(tasks.dueAt, today), lte(tasks.dueAt, tonight)))
      .orderBy(asc(tasks.dueAt)),
    waitingApprovals(),
    recentActivity(8),
    db
      .select({ a: activities, first: contacts.firstName, last: contacts.lastName })
      .from(activities)
      .leftJoin(contacts, eq(activities.contactId, contacts.id))
      .orderBy(desc(activities.occurredAt))
      .limit(6),
    currentMrr().catch(() => 0),
  ]);

  const dials = callsToday.reduce((s, r) => s + r.n, 0);
  const convos = callsToday
    .filter((r) => r.outcome && ["connected", "meeting_booked", "not_interested", "call_back"].includes(r.outcome))
    .reduce((s, r) => s + r.n, 0);
  const goal = readConfig().callGoal ?? 50;
  const ring = 176 - Math.min(1, dials / goal) * 176;
  const openStages = pipeline.filter((p) => !["won", "lost"].includes(p.stage));
  const openValue = openStages.reduce((s, p) => s + p.total, 0);
  const openCount = openStages.reduce((s, p) => s + p.n, 0);
  const maxStage = Math.max(1, ...openStages.map((p) => p.n));
  const nextList = callLists.find((l) => (l.remaining ?? 0) > 0);
  const paused = pauseState();
  const liveDepts = paused.all ? 0 : DEPARTMENTS.filter((d) => !paused.departments.includes(d)).length;
  const okCount = okList.length + toReview.length;
  const meetingTasks = due.filter((t) => t.type !== "meeting");

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const parts = [
    okCount ? `${okCount} thing${okCount === 1 ? "" : "s"} need${okCount === 1 ? "s" : ""} your OK` : "nothing waiting on your OK",
    meetings.length ? `${meetings.length} meeting${meetings.length === 1 ? "" : "s"} today` : null,
    dials < goal ? `${goal - dials} calls to hit today's goal` : "call goal done",
  ].filter(Boolean);
  const summary = parts.join(", ").replace(/, ([^,]*)$/, ", and $1");

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Link
          href="/team"
          className="flex items-center gap-2.5 rounded-full bg-ink-900/70 px-4 py-2 text-sm text-zinc-200 ring-1 ring-ink-700 backdrop-blur-md hover:ring-ink-600"
        >
          <LiveDot live={liveDepts > 0} /> {liveDepts} of {DEPARTMENTS.length} departments live
        </Link>
        <form action={setStopAll.bind(null, !paused.all)}>
          <button
            type="submit"
            className={
              paused.all
                ? "os-pill flex items-center gap-2.5 rounded-full bg-lime-400 py-2 pl-5 pr-4 text-sm font-semibold text-[#030d11]"
                : "os-pill flex items-center gap-2.5 rounded-full py-2 pl-5 pr-4 text-sm font-semibold text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/10"
            }
          >
            {paused.all ? "Start all agents" : "Stop all agents"}
            <span className={paused.all ? "size-0 border-y-[6px] border-l-[9px] border-y-transparent border-l-[#030d11]" : "size-3 bg-rose-400"} />
          </button>
        </form>
      </div>

      <section className="os-hero relative overflow-hidden rounded-xl px-9 py-9">
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/55 to-black/10" />
        <div className="relative flex max-w-3xl flex-col gap-4">
          <span className="flex items-center gap-2 self-start rounded bg-white px-2.5 py-1 text-[13px] font-medium text-[#030d11]">
            <span className="size-2 bg-[#030d11]" />
            {new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} · {clock(new Date())}
          </span>
          <h1 className="text-5xl font-black leading-none tracking-tight text-white">{greeting}, Hunter</h1>
          <p className="text-[17px] text-zinc-200">{summary.charAt(0).toUpperCase() + summary.slice(1)}.</p>
          <div className="mt-1 flex flex-wrap gap-2.5">
            <PillLink href={nextList ? `/lists/${nextList.id}/call` : "/lists"} tone="dark">
              Start calling
            </PillLink>
            {okCount > 0 && (
              <PillLink href="#ok" tone="white">
                Review {okCount} approval{okCount === 1 ? "" : "s"}
              </PillLink>
            )}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="os-rise col-span-2 flex items-center gap-4 rounded-lg bg-ink-900/70 p-4 ring-1 ring-ink-700 backdrop-blur-md lg:col-span-1">
          <svg width="58" height="58" viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
            <defs>
              <linearGradient id="callring" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#8b5cf6" />
                <stop offset=".5" stopColor="#ff3ea5" />
                <stop offset="1" stopColor="#ff791b" />
              </linearGradient>
            </defs>
            <circle cx="32" cy="32" r="28" fill="none" stroke="#172126" strokeWidth="6" />
            <circle cx="32" cy="32" r="28" fill="none" stroke="url(#callring)" strokeWidth="6" strokeDasharray="176" strokeDashoffset={ring} transform="rotate(-90 32 32)" />
          </svg>
          <div>
            <div className="os-label text-zinc-400">/ Calls today</div>
            <div className="text-[28px] font-bold leading-tight tabular-nums text-white">
              {dials}
              <span className="text-[15px] font-normal text-zinc-500"> / {goal}</span>
            </div>
            <div className="text-xs text-zinc-500">{convos} conversations</div>
          </div>
        </div>
        <Kpi label="Needs your OK" value={okCount} hint={okCount ? "Waiting below" : "All clear"} hintColor={okCount ? "#ff9a4d" : undefined} href="#ok" />
        <Kpi label="Tasks due" value={meetingTasks.length} hint="Follow-ups for today" href="/tasks" />
        <Kpi label="Open pipeline" value={money(openValue)} hint={`${openCount} open deals`} href="/pipeline" />
        <Kpi label="Clients" value={clientCount[0]?.n ?? 0} hint={mrr ? `${money(mrr)}/mo recurring` : "On a monthly plan or Own It"} hintColor="#b6f23a" href="/clients" />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel
          id="ok"
          label="Needs your OK"
          count={okCount}
          glow
          className="lg:col-span-3"
          right={<span className="text-xs text-zinc-400">Nothing goes out until you approve</span>}
        >
          {okCount === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-400">
              All clear. When an agent drafts a reply, builds a preview or wants to spend money, it waits here for you.
            </p>
          ) : (
            <ul className="divide-y divide-ink-800">
              {okList.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <div className="min-w-0 flex-[1_1_280px]">
                    <div className="flex items-center gap-2 text-[13px]">
                      <DeptDot color={deptColor(a.department)} />
                      <span className="font-semibold" style={{ color: deptColor(a.department) }}>
                        {a.department}
                      </span>
                      <span className="text-zinc-500">· {GATE_LABELS[a.gate] ?? a.gate}</span>
                    </div>
                    <div className="mt-1 text-[15px] font-semibold text-white">{a.title}</div>
                    {a.detail && <div className="mt-0.5 text-sm text-zinc-400">{a.detail}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    {a.link && (
                      <a href={a.link} target={a.link.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="rounded-full px-4 py-2 text-sm text-zinc-200 ring-1 ring-ink-600 hover:bg-ink-800">
                        Open
                      </a>
                    )}
                    <form action={decideApproval.bind(null, a.id, "declined")}>
                      <button type="submit" className="rounded-full px-4 py-2 text-sm text-zinc-300 ring-1 ring-ink-600 hover:bg-ink-800">
                        No
                      </button>
                    </form>
                    <form action={decideApproval.bind(null, a.id, "approved")}>
                      <button type="submit" className="os-pill flex items-center gap-2 rounded-full bg-accent-500 py-2 pl-5 pr-3.5 text-sm font-semibold text-[#030d11] hover:bg-accent-400">
                        {a.ctaLabel || "Approve"} <Arrow />
                      </button>
                    </form>
                  </div>
                </li>
              ))}
              {toReview.map((r) => (
                <li key={`rec-${r.id}`} className="flex flex-wrap items-center gap-4 px-5 py-4">
                  <div className="min-w-0 flex-[1_1_280px]">
                    <div className="flex items-center gap-2 text-[13px]">
                      <DeptDot color={deptColor("Sales Support")} />
                      <span className="font-semibold" style={{ color: deptColor("Sales Support") }}>
                        Call notes
                      </span>
                      <span className="text-zinc-500">· review</span>
                    </div>
                    <div className="mt-1 text-[15px] font-semibold text-white">Call summary ready: {r.fileName}</div>
                    <div className="mt-0.5 text-sm text-zinc-400">Check what the AI pulled out of the recording, then apply it to the contact.</div>
                  </div>
                  <Link href={`/recordings/${r.id}`} className="os-pill flex items-center gap-2 rounded-full bg-accent-500 py-2 pl-5 pr-3.5 text-sm font-semibold text-[#030d11] hover:bg-accent-400">
                    Review <Arrow />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel label="Today" className="lg:col-span-2">
          <ul className="divide-y divide-ink-800 px-5">
            {meetings.map((m) => (
              <li key={`m-${m.id}`} className="flex gap-4 py-3">
                <span className="w-16 shrink-0 pt-0.5 font-mono text-xs text-[#4cc3ff]">{m.dueAt ? clock(m.dueAt) : ""}</span>
                <div className="min-w-0">
                  {m.contactId ? (
                    <Link href={`/contacts/${m.contactId}`} className="font-medium text-white hover:text-accent-300">
                      {m.title}
                    </Link>
                  ) : (
                    <span className="font-medium text-white">{m.title}</span>
                  )}
                  <div className="text-xs text-zinc-500">Meeting</div>
                </div>
              </li>
            ))}
            {meetingTasks.slice(0, 6).map((t) => (
              <TaskRow key={t.id} t={t} />
            ))}
            {!meetings.length && !meetingTasks.length && <li className="py-8 text-center text-sm text-zinc-400">No meetings or follow-ups due today.</li>}
          </ul>
          <div className="space-y-3 px-5 pb-5 pt-3">
            {nextList ? (
              <Link
                href={`/lists/${nextList.id}/call`}
                className="os-pill flex items-center justify-between rounded-full bg-accent-500 py-3 pl-6 pr-4 text-[15px] font-semibold text-[#030d11] shadow-[0_10px_30px_-12px_rgba(255,121,27,0.9)] hover:bg-accent-400"
              >
                {nextList.name}: {nextList.remaining} left <Arrow />
              </Link>
            ) : (
              <PillLink href="/lists" className="w-full justify-between">
                Make a call list
              </PillLink>
            )}
            <form action={saveCallGoal} className="flex items-center justify-end gap-2 text-xs text-zinc-500">
              Daily call goal
              <input
                name="goal"
                type="number"
                min={1}
                max={1000}
                defaultValue={goal}
                aria-label="Daily call goal"
                className="w-16 rounded-md bg-ink-850 px-2 py-1 text-zinc-100 ring-1 ring-inset ring-ink-700"
              />
              <button type="submit" className="rounded-full px-3 py-1 text-zinc-300 ring-1 ring-ink-600 hover:bg-ink-800">
                Set
              </button>
            </form>
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel
          label="Live team feed"
          className="lg:col-span-3"
          right={
            <Link href="/team" className="os-pill flex items-center gap-1.5 text-sm text-accent-400 hover:text-white">
              Open Team <Arrow className="size-3.5" />
            </Link>
          }
        >
          {feed.length ? (
            <ul className="divide-y divide-ink-800 px-5 pb-2">
              {feed.map((f) => (
                <li key={f.id} className="os-rise flex items-baseline gap-3 py-2.5 text-sm">
                  <span className="w-[70px] shrink-0 font-mono text-[11px] text-zinc-500">{when(f.occurredAt)}</span>
                  <span className="w-[104px] shrink-0 text-[13px] font-semibold" style={{ color: deptColor(f.department) }}>
                    {f.department}
                  </span>
                  <span className="min-w-0 text-zinc-200">
                    {f.link ? (
                      <a href={f.link} className="hover:text-white" target={f.link.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                        {f.text}
                      </a>
                    ) : (
                      f.text
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="px-5 pb-4">
              <p className="py-4 text-sm text-zinc-400">
                Your agents report here once they&apos;re on. Until then, here&apos;s your own latest activity.
              </p>
              <ul className="divide-y divide-ink-800">
                {recent.map(({ a, first, last }) => (
                  <li key={a.id} className="flex items-center gap-3 py-2.5 text-sm">
                    <span className="w-[70px] shrink-0 font-mono text-[11px] text-zinc-500">{when(a.occurredAt)}</span>
                    <span className="text-zinc-400">{ACTIVITY_LABELS[a.type]}</span>
                    {a.contactId && (
                      <Link href={`/contacts/${a.contactId}`} className="truncate text-zinc-100 hover:text-accent-300">
                        {fullName({ firstName: first ?? "", lastName: last })}
                      </Link>
                    )}
                    {a.outcome && <Badge className={OUTCOME_COLORS[a.outcome]}>{OUTCOME_LABELS[a.outcome]}</Badge>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel label="Pipeline" className="lg:col-span-2" right={<Link href="/pipeline" className="text-sm text-accent-400 hover:text-white">Open</Link>}>
          <div className="space-y-3.5 p-5">
            {DEAL_STAGES.filter((s) => !["won", "lost"].includes(s)).map((s) => {
              const p = pipeline.find((x) => x.stage === s);
              return (
                <div key={s}>
                  <div className="flex justify-between text-sm">
                    <span className="text-zinc-300">{STAGE_LABELS[s]}</span>
                    <span className="font-bold tabular-nums text-white">
                      {p?.n ?? 0} <span className="font-normal text-zinc-500">· {money(p?.total ?? 0)}</span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-1 bg-ink-800">
                    <div className="h-1 bg-gradient-to-r from-violet-brand via-hot-500 to-accent-500" style={{ width: `${((p?.n ?? 0) / maxStage) * 100}%` }} />
                  </div>
                </div>
              );
            })}
            <div className="flex justify-between border-t border-ink-800 pt-3 text-sm">
              <span className="text-zinc-400">Won</span>
              <span className="font-bold text-lime-300">{money(pipeline.find((p) => p.stage === "won")?.total ?? 0)}</span>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, hintColor, href }: { label: string; value: React.ReactNode; hint?: string; hintColor?: string; href: string }) {
  return (
    <Link href={href} className="os-rise rounded-lg bg-ink-900/70 p-4 ring-1 ring-ink-700 backdrop-blur-md transition-colors hover:ring-hot-500/40">
      <div className="os-label text-zinc-400">/ {label}</div>
      <div className="mt-1 text-[28px] font-bold leading-tight tabular-nums text-white">{value}</div>
      {hint && (
        <div className="mt-0.5 text-xs" style={{ color: hintColor ?? "#8a989e" }}>
          {hint}
        </div>
      )}
    </Link>
  );
}

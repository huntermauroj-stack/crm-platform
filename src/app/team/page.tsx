import Link from "next/link";
import { Button, cx } from "@/components/ui";
import { DeptDot, LiveDot, Panel } from "@/components/os/bits";
import { DEPARTMENTS } from "@/db/schema";
import { readConfig } from "@/lib/config";
import { addDays, startOfToday } from "@/lib/format";
import { departmentStats, pauseState, recentActivity, waitingApprovalCount } from "@/lib/agent-feed";
import { resendDirection, sendDirection, setStopAll, syncFeedNow, toggleDepartment } from "@/lib/agent-actions";
import { claudeLinked, isRecipient, PROJECT_MANAGER, recentTeamMessages } from "@/lib/team-messages";
import { DirectForm } from "@/components/os/direct-form";
import { DEPT_INFO, deptColor } from "@/lib/departments";

export const metadata = { title: "Team" };
export const dynamic = "force-dynamic";

function ago(d: Date) {
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function stamp(d: Date) {
  const today = startOfToday();
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d >= today) return t;
  if (d >= addDays(today, -1)) return `Yesterday ${t}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${t}`;
}

const STATUS_STYLE: Record<string, string> = {
  done: "text-lime-300",
  info: "text-zinc-400",
  waiting: "text-accent-400",
  problem: "text-red-400",
  paused: "text-zinc-500",
};

const GATES = ["Spending money", "First contact with anyone", "Contracts", "A client site going live"];

export default async function TeamPage({ searchParams }: PageProps<"/team">) {
  const sp = await searchParams;
  const dept = typeof sp.dept === "string" && (DEPARTMENTS as readonly string[]).includes(sp.dept) ? sp.dept : undefined;
  const problems = sp.problems === "1";

  const to = typeof sp.to === "string" && isRecipient(sp.to) ? sp.to : PROJECT_MANAGER;

  const [stats, log, okCount, messages] = await Promise.all([
    departmentStats(startOfToday()),
    recentActivity(60, dept, problems),
    waitingApprovalCount(),
    recentTeamMessages(12),
  ]);
  const linked = claudeLinked();
  const recipients = [
    { name: PROJECT_MANAGER, color: "#ff791b", hint: "Claude. Plans the work and hands it to the right department." },
    ...DEPARTMENTS.map((d) => ({ name: d, color: DEPT_INFO[d].color, hint: DEPT_INFO[d].blurb })),
  ];
  const pause = pauseState();
  const cfg = readConfig();
  const sync = cfg.agentFeedLastSync;
  const liveCount = pause.all ? 0 : DEPARTMENTS.filter((d) => !pause.departments.includes(d)).length;
  const doneToday = stats.reduce((s, x) => s + x.done, 0);

  const filterHref = (d?: string, p?: boolean) => {
    const q = new URLSearchParams();
    if (d) q.set("dept", d);
    if (p) q.set("problems", "1");
    const s = q.toString();
    return s ? `/team?${s}` : "/team";
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="os-hero os-rise relative overflow-hidden rounded-xl p-8 ring-1 ring-white/10">
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="os-label text-white/80">/ Your AI team</p>
            <h1 className="mt-3 text-5xl font-black tracking-tight text-white">Team</h1>
            <p className="mt-3 max-w-xl text-[15px] text-white/85">
              {liveCount} of {DEPARTMENTS.length} departments live · {doneToday} things done today · {okCount} waiting on your OK. You see everything, and you can stop any of it.
            </p>
          </div>
          <form action={setStopAll.bind(null, !pause.all)}>
            <Button
              variant={pause.all ? "success" : "danger"}
              className={cx("!px-6 !py-3 text-[15px]", !pause.all && "!bg-black/70 !text-white ring-1 ring-red-400/60 hover:!bg-red-600")}
            >
              {pause.all ? "Start all agents" : "Stop all agents"}
            </Button>
          </form>
        </div>
      </section>

      <Panel
        id="direct"
        label="Direct the team"
        glow
        right={
          linked ? (
            <span className="flex items-center gap-2 os-label text-zinc-500">
              <LiveDot color="#b6f23a" /> Claude linked
            </span>
          ) : (
            <Link href="/settings#claude-link" className="os-label text-accent-400 hover:text-accent-300">
              Link Claude in Settings
            </Link>
          )
        }
      >
        <div className="px-5 py-4">
          <DirectForm action={sendDirection} recipients={recipients} defaultTo={to} linked={linked} />
        </div>
        {messages.length > 0 && (
          <ul className="divide-y divide-ink-700/70 border-t border-ink-700">
            {messages.map((m) => (
              <li key={m.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="flex items-center gap-2 text-xs text-zinc-400">
                    <DeptDot color={m.toWho === PROJECT_MANAGER ? "#ff791b" : deptColor(m.toWho)} />
                    You → {m.toWho}
                    <span className="font-mono text-zinc-600">{stamp(m.createdAt)}</span>
                  </span>
                  <span className="flex items-center gap-3 text-xs">
                    {m.status === "failed" ? (
                      <>
                        <span className="text-red-400">Not sent: {m.error}</span>
                        <form action={resendDirection.bind(null, m.id)}>
                          <Button size="sm">Try again</Button>
                        </form>
                      </>
                    ) : m.status === "answered" ? (
                      <span className="text-lime-300">Answered {m.repliedAt ? ago(m.repliedAt) : ""}</span>
                    ) : m.status === "sending" ? (
                      <span className="text-zinc-500">Sending…</span>
                    ) : (
                      <span className="text-accent-400">With Claude · reply in your project chat</span>
                    )}
                    {m.sessionUrl && (
                      <a href={m.sessionUrl} target="_blank" rel="noreferrer" className="text-zinc-400 hover:text-white">
                        Open in Claude ↗
                      </a>
                    )}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-zinc-200">{m.text}</p>
                {m.reply && (
                  <div className="mt-2 border-l-2 border-accent-500/60 pl-3 text-zinc-300">
                    <p className="os-label text-zinc-500">/ Claude</p>
                    <p className="mt-0.5 whitespace-pre-wrap">{m.reply}</p>
                    {m.replyLink && (
                      <a href={m.replyLink} target="_blank" rel="noreferrer" className="text-xs text-accent-400 hover:underline">
                        Open the result ↗
                      </a>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel label="Project manager" right={<span className="os-label text-zinc-500">Claude · runs the departments for you</span>}>
        <div className="grid gap-4 px-5 py-4 text-sm text-zinc-300 md:grid-cols-[1fr_auto]">
          <div>
            <p>Agents run on their own, but these always wait for your OK on the Dashboard:</p>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {GATES.map((g) => (
                <li key={g} className="flex items-center gap-2">
                  <span className="inline-block size-1.5 bg-accent-500" />
                  {g}
                </li>
              ))}
            </ul>
          </div>
          <div className="text-xs text-zinc-500 md:max-w-xs">
            You also get one daily email with the same activity. Nothing here texts you.
          </div>
        </div>
      </Panel>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {stats.map((s) => {
          const info = DEPT_INFO[s.department];
          const paused = pause.all || pause.departments.includes(s.department);
          return (
            <section
              key={s.department}
              className="relative flex min-w-0 flex-col overflow-hidden rounded-lg bg-ink-900/70 ring-1 ring-ink-700 backdrop-blur-md"
            >
              <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: info.color, opacity: paused ? 0.3 : 1 }} />
              <header className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
                <div className="min-w-0">
                  <p className="os-label" style={{ color: info.color }}>
                    / {info.code}
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-white">{s.department}</h3>
                  <p className="text-xs text-zinc-500">{info.head}</p>
                </div>
                <form action={toggleDepartment.bind(null, s.department)}>
                  <button
                    disabled={pause.all}
                    title={pause.all ? "Stop all is on" : paused ? "Turn back on" : "Pause this department"}
                    className={cx(
                      "flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors disabled:opacity-50",
                      paused ? "text-zinc-400 ring-ink-600 hover:text-white" : "text-white ring-white/20 hover:ring-white/40",
                    )}
                  >
                    <LiveDot color={info.color} live={!paused} />
                    {paused ? "Paused" : "Live"}
                  </button>
                </form>
              </header>
              <p className="px-5 text-sm text-zinc-400">
                {info.blurb}{" "}
                <Link href={`/team?to=${encodeURIComponent(s.department)}#direct`} className="whitespace-nowrap text-accent-400 hover:text-accent-300">
                  Direct →
                </Link>
              </p>
              <div className="mt-3 grid grid-cols-2 gap-px border-y border-ink-700 bg-ink-700">
                <Link href={filterHref(s.department)} className="bg-ink-900/90 px-5 py-2.5 hover:bg-ink-850">
                  <div className="text-2xl font-black text-white">{s.done}</div>
                  <div className="os-label text-zinc-500">done today</div>
                </Link>
                <Link href="/#ok" className="bg-ink-900/90 px-5 py-2.5 hover:bg-ink-850">
                  <div className={cx("text-2xl font-black", s.waiting ? "text-accent-500" : "text-white")}>{s.waiting}</div>
                  <div className="os-label text-zinc-500">needs your OK</div>
                </Link>
              </div>
              <ul className="flex-1 space-y-1.5 px-5 py-3 text-sm">
                {info.jobs.map((job) => {
                  const last = s.lastRuns.find((r) => r.job === job);
                  return (
                    <li key={job} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 text-zinc-300">
                        <DeptDot color={paused ? "#4b5a61" : info.color} />
                        {job}
                      </span>
                      <span className="text-xs text-zinc-500">{last ? ago(last.at) : "not run yet"}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <Panel
        label="Activity log"
        count={log.length}
        right={
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500">
              {cfg.agentFeedUrl ? (
                sync ? (
                  sync.error ? (
                    <span className="text-red-400">Agent feed: {sync.error}</span>
                  ) : (
                    <>Agent feed synced {ago(new Date(sync.at))}</>
                  )
                ) : (
                  "Agent feed not synced yet"
                )
              ) : (
                <Link href="/settings#agent-feed" className="hover:text-white">
                  Connect the agent feed in Settings
                </Link>
              )}
            </span>
            {cfg.agentFeedUrl && (
              <form action={syncFeedNow}>
                <Button size="sm">Sync now</Button>
              </form>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap gap-1.5 border-b border-ink-700 px-5 py-3 text-xs">
          <FilterChip href={filterHref(undefined, problems)} active={!dept}>
            All
          </FilterChip>
          {DEPARTMENTS.map((d) => (
            <FilterChip key={d} href={filterHref(d, problems)} active={dept === d} color={deptColor(d)}>
              {d}
            </FilterChip>
          ))}
          <span className="mx-1 w-px bg-ink-700" />
          <FilterChip href={filterHref(dept, !problems)} active={problems} color="#f87171">
            Problems only
          </FilterChip>
        </div>
        {log.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-500">
            Nothing here yet. As agents and Rapport do work, every step shows up here with its department.
          </p>
        ) : (
          <table className="w-full text-sm">
            <tbody className="divide-y divide-ink-700/70">
              {log.map((a) => (
                <tr key={a.id} className="hover:bg-white/[0.02]">
                  <td className="whitespace-nowrap py-2.5 pl-5 pr-3 font-mono text-xs text-zinc-500">{stamp(a.occurredAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="flex items-center gap-2 text-xs text-zinc-300">
                      <DeptDot color={deptColor(a.department)} />
                      {a.department}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-zinc-200">
                    {a.job && <span className="mr-2 text-zinc-500">{a.job} ·</span>}
                    {a.link ? (
                      <a href={a.link} className="hover:text-accent-400" target={a.link.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                        {a.text}
                      </a>
                    ) : (
                      a.text
                    )}
                  </td>
                  <td className={cx("whitespace-nowrap py-2.5 pl-3 pr-5 text-right text-xs", STATUS_STYLE[a.status] ?? "text-zinc-400")}>
                    {a.result ?? a.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function FilterChip({ href, active, color, children }: { href: string; active: boolean; color?: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cx(
        "flex items-center gap-1.5 rounded-full px-3 py-1 ring-1 transition-colors",
        active ? "bg-white text-[#030d11] ring-white" : "text-zinc-400 ring-ink-600 hover:text-white",
      )}
    >
      {color && <span className="inline-block size-1.5" style={{ background: color }} />}
      {children}
    </Link>
  );
}

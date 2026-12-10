"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteScorecard, savePicks, setCheck } from "@/lib/scorecard-actions";
import { AREAS, grade, summarize, type CheckResult, type Score } from "@/lib/scorecard-defs";
import { Badge, Button, Card, cx, Input } from "./ui";

const tone = (p: number | null) => (p == null ? "text-zinc-500" : p >= 70 ? "text-emerald-300" : p >= 50 ? "text-amber-300" : "text-rose-300");
const bar = (p: number | null) => (p == null ? "bg-zinc-700" : p >= 70 ? "bg-emerald-400" : p >= 50 ? "bg-amber-400" : "bg-rose-400");

export function ScorecardView({
  id,
  name,
  trade,
  town,
  picks,
  checks,
  ranAt,
  notes,
}: {
  id: number;
  name: string;
  trade: string;
  town: string;
  picks: string;
  checks: Record<string, CheckResult>;
  ranAt: number;
  notes: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pickText, setPickText] = useState(picks);
  const [copied, setCopied] = useState(false);
  const s = summarize(checks);
  const pickList = pickText.split(",").map((x) => x.trim()).filter(Boolean);

  const summaryText =
    `${name} visibility check (${trade}, ${town}): ${s.total ?? "n/a"}/100.\n` +
    s.areas.filter((a) => a.pct != null).map((a) => `- ${a.name}: ${grade(a.pct as number)}`).join("\n") +
    (pickList.length ? `\nAI and Google recommend instead: ${pickList.join(", ")}.` : "") +
    `\nTop fixes:\n` +
    s.fixes.map((f, i) => `${i + 1}. ${f.fix}`).join("\n");

  const set = (checkId: string, score: Score) => start(async () => { await setCheck(id, checkId, score); router.refresh(); });

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Score" className="lg:col-span-1">
          <div className="p-4">
            <div className="text-5xl font-black tabular-nums text-white">
              {s.total ?? "—"}
              <span className="text-lg font-medium text-zinc-500">/100</span>
            </div>
            <p className="mt-1 text-xs text-zinc-500">{s.done} of 15 checks scored. Unverified checks are left out of the score, never guessed.</p>
            <div className="mt-4 space-y-3">
              {s.areas.map((a) => (
                <div key={a.key}>
                  <div className="flex justify-between text-sm">
                    <span className="text-zinc-300">{a.name}</span>
                    <span className={cx("font-bold", tone(a.pct))}>{a.pct == null ? "—" : grade(a.pct)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-ink-800">
                    <div className={cx("h-2 rounded-full", bar(a.pct))} style={{ width: `${a.pct ?? 0}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
        <div className="space-y-6 lg:col-span-2">
          <Card title="Top fixes">
            <ol className="divide-y divide-ink-700">
              {s.fixes.length ? (
                s.fixes.map((f, i) => (
                  <li key={f.id} className="flex gap-3 px-4 py-3 text-sm text-zinc-200">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-500 text-xs font-bold text-[#030d11]">{i + 1}</span>
                    {f.fix}
                  </li>
                ))
              ) : (
                <li className="px-4 py-3 text-sm text-zinc-400">Nothing to fix in what was checked.</li>
              )}
            </ol>
          </Card>
          <Card title="Who AI and Google recommend instead">
            <div className="space-y-2 p-4">
              <div className="flex flex-wrap gap-1.5">
                {pickList.length ? pickList.map((p) => <Badge key={p}>{p}</Badge>) : <span className="text-sm text-zinc-500">None found.</span>}
              </div>
              <div className="flex gap-2">
                <Input value={pickText} onChange={(e) => setPickText(e.target.value)} placeholder="Comma separated, edit to correct" />
                <Button size="sm" onClick={() => start(async () => { await savePicks(id, pickText); })}>Save</Button>
              </div>
            </div>
          </Card>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={async () => {
                await navigator.clipboard.writeText(summaryText);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy summary for an email"}
            </Button>
            <Button variant="danger" onClick={() => start(async () => { await deleteScorecard(id); router.push("/scorecards"); })}>Delete</Button>
            <span className="text-xs text-zinc-500">Ran {new Date(ranAt).toLocaleString()}. Results are a snapshot and can change.</span>
          </div>
        </div>
      </div>

      {notes.length > 0 && (
        <div className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200 ring-1 ring-amber-500/30">
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      )}

      {AREAS.map((a) => (
        <Card key={a.key} title={a.name}>
          <ul className="divide-y divide-ink-700">
            {a.checks.map((c) => {
              const r = checks[c.id];
              const v = r?.score ?? null;
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-white">{c.label}</div>
                    <p className="mt-0.5 text-xs text-zinc-400">{r?.note || c.how}</p>
                    <p className="text-[11px] text-zinc-600">Source: {r?.source ?? "—"}{r && !r.auto ? " (your answer)" : ""}</p>
                  </div>
                  <div className="flex overflow-hidden rounded-md ring-1 ring-ink-600">
                    {(
                      [
                        ["Yes", 2, "bg-emerald-500 text-[#030d11]"],
                        ["Partly", 1, "bg-amber-400 text-[#030d11]"],
                        ["No", 0, "bg-rose-500 text-white"],
                      ] as const
                    ).map(([label, n, on]) => (
                      <button key={label} disabled={pending} onClick={() => set(c.id, v === n ? null : n)} className={cx("px-3 py-1 text-xs font-medium", v === n ? on : "bg-ink-900 text-zinc-400 hover:text-white")}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {v == null && <Badge className="bg-zinc-500/15 text-zinc-300 ring-zinc-500/30">Unverified</Badge>}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

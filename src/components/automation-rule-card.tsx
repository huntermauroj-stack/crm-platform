"use client";

import { useState, useTransition } from "react";
import { ACTION_LABELS, TRIGGERS, type AutomationAction } from "@/lib/automation-defs";
import { deleteRule, toggleRule } from "@/lib/automation-actions";
import { OUTCOME_LABELS, STAGE_LABELS, STATUS_LABELS } from "@/lib/labels";
import { AutomationEditor, type EditableRule } from "./automation-editor";
import { Badge, Button, cx } from "./ui";

function whenText(r: EditableRule) {
  const t = TRIGGERS[r.trigger];
  const v = r.triggerValue;
  let s: string = t.label;
  if (v) {
    const label =
      t.value === "stage"
        ? STAGE_LABELS[v as keyof typeof STAGE_LABELS]
        : t.value === "outcome"
          ? OUTCOME_LABELS[v as keyof typeof OUTCOME_LABELS]
          : t.value === "status"
            ? STATUS_LABELS[v as keyof typeof STATUS_LABELS]
            : `"${v}"`;
    s += `: ${label ?? v}`;
  }
  if (t.timed) s += ` (${r.days ?? 7}+ days)`;
  if (r.onlyStatus) s += ` · only ${STATUS_LABELS[r.onlyStatus as keyof typeof STATUS_LABELS] ?? r.onlyStatus}s`;
  if (r.onlyTag) s += ` · tag ${r.onlyTag}`;
  return s;
}

function stepText(a: AutomationAction) {
  switch (a.kind) {
    case "task":
      return `${a.title}${a.dueDays ? ` (in ${a.dueDays}d)` : ""}`;
    case "status":
      return `Status → ${STATUS_LABELS[a.status]}`;
    case "tag":
      return `Tag "${a.tag}"`;
    case "list":
      return "Add to call list";
    case "deal_stage":
      return `Deal → ${STAGE_LABELS[a.stage]}`;
    case "note":
      return `Note: ${a.text}`;
    case "project":
      return "Start a delivery project";
    case "webhook":
      return a.url.includes("your-n8n-url") ? "Send to n8n (paste your webhook URL)" : `Send to ${a.url.replace(/^https?:\/\//, "").split("/")[0]}`;
  }
}

export function AutomationRuleCard({
  rule,
  enabled,
  runCount,
  lastRun,
  paused,
  lists,
}: {
  rule: EditableRule & { id: number };
  enabled: boolean;
  runCount: number;
  lastRun: string | null;
  paused: boolean;
  lists: { id: number; name: string }[];
}) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  if (editing) return <AutomationEditor rule={rule} lists={lists} onDone={() => setEditing(false)} />;
  return (
    <div className={cx("flex flex-wrap items-start gap-3 px-4 py-3", !enabled && "opacity-60")}>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        title={enabled ? "On: click to turn off" : "Off: click to turn on"}
        disabled={pending}
        onClick={() => start(() => toggleRule(rule.id))}
        className={cx("mt-0.5 h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors", enabled ? "bg-accent-500" : "bg-ink-700")}
      >
        <span className={cx("block size-4 rounded-full bg-white transition-transform", enabled && "translate-x-4")} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-white">{rule.name}</span>
          {paused && enabled && <Badge className="bg-amber-500/10 text-amber-300 ring-amber-500/30">Paused</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-zinc-400">
          <span className="text-zinc-500">When</span> {whenText(rule)}
        </p>
        <ul className="mt-1 space-y-0.5 text-xs text-zinc-300">
          {rule.actions.map((a, i) => (
            <li key={i} title={ACTION_LABELS[a.kind]}>
              <span className="mr-1.5 inline-block size-1.5 bg-accent-400 align-middle" />
              {stepText(a)}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[11px] text-zinc-500">
          Ran {runCount} {runCount === 1 ? "time" : "times"}
          {lastRun && ` · last ${lastRun}`}
        </p>
      </div>
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            if (confirm(`Delete "${rule.name}"?`)) start(() => deleteRule(rule.id));
          }}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}

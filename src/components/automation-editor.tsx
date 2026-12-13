"use client";

import { useState, useTransition } from "react";
import { CONTACT_STATUSES, DEAL_STAGES, DEPARTMENTS } from "@/lib/constants";
import {
  ACTION_LABELS,
  MERGE_HELP,
  TASK_TYPES,
  TRIGGER_KEYS,
  TRIGGERS,
  triggerOptions,
  type ActionKind,
  type AutomationAction,
  type TriggerKey,
} from "@/lib/automation-defs";
import { OUTCOME_LABELS, STAGE_LABELS, STATUS_LABELS } from "@/lib/labels";
import { saveRule } from "@/lib/automation-actions";
import { Button, Field, Input, Select } from "./ui";
import { Icon } from "./icons";

export type EditableRule = {
  id: number | null;
  name: string;
  department: string;
  trigger: TriggerKey;
  triggerValue: string | null;
  days: number | null;
  onlyStatus: string | null;
  onlyTag: string | null;
  actions: AutomationAction[];
};

const BLANK: EditableRule = {
  id: null,
  name: "",
  department: "Sales Support",
  trigger: "deal_stage",
  triggerValue: null,
  days: 7,
  onlyStatus: null,
  onlyTag: null,
  actions: [{ kind: "task", title: "", taskType: "todo", dueDays: 0 }],
};

function valueLabel(trigger: TriggerKey, v: string) {
  const kind = TRIGGERS[trigger].value;
  if (kind === "stage") return STAGE_LABELS[v as keyof typeof STAGE_LABELS] ?? v;
  if (kind === "outcome") return OUTCOME_LABELS[v as keyof typeof OUTCOME_LABELS] ?? v;
  if (kind === "status") return STATUS_LABELS[v as keyof typeof STATUS_LABELS] ?? v;
  return v;
}

function blankAction(kind: ActionKind): AutomationAction {
  switch (kind) {
    case "task":
      return { kind, title: "", taskType: "todo", dueDays: 0 };
    case "status":
      return { kind, status: "lead" };
    case "tag":
      return { kind, tag: "" };
    case "list":
      return { kind, listId: 0 };
    case "deal_stage":
      return { kind, stage: "discovery" };
    case "note":
      return { kind, text: "" };
    case "webhook":
      return { kind, url: "" };
    case "project":
      return { kind };
  }
}

export function AutomationEditor({ rule, lists, onDone }: { rule?: EditableRule; lists: { id: number; name: string }[]; onDone?: () => void }) {
  const [r, setR] = useState<EditableRule>(rule ?? BLANK);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = TRIGGERS[r.trigger];
  const opts = triggerOptions(r.trigger);

  const setAction = (i: number, a: AutomationAction) => setR({ ...r, actions: r.actions.map((x, j) => (j === i ? a : x)) });

  return (
    <form
      className="space-y-4 p-4"
      action={(fd) => {
        fd.set("actions", JSON.stringify(r.actions));
        start(async () => {
          const res = await saveRule(r.id, fd);
          if (res.error) setError(res.error);
          else {
            setError(null);
            if (!r.id) setR(BLANK);
            onDone?.();
          }
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Rule name">
          <Input name="name" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="e.g. Deal won: start onboarding" required />
        </Field>
        <Field label="Department">
          <Select name="department" value={r.department} onChange={(e) => setR({ ...r, department: e.target.value })}>
            {DEPARTMENTS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="rounded-lg bg-ink-850 p-3 ring-1 ring-ink-700">
        <div className="mb-2 font-mono text-[11px] uppercase tracking-wider text-zinc-500">/ When</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="This happens">
            <Select
              name="trigger"
              value={r.trigger}
              onChange={(e) => setR({ ...r, trigger: e.target.value as TriggerKey, triggerValue: null })}
            >
              {TRIGGER_KEYS.map((k) => (
                <option key={k} value={k}>
                  {TRIGGERS[k].label}
                </option>
              ))}
            </Select>
          </Field>
          {t.value === "text" ? (
            <Field label="Task title contains (blank = any task)">
              <Input name="triggerValue" value={r.triggerValue ?? ""} onChange={(e) => setR({ ...r, triggerValue: e.target.value })} placeholder="e.g. Go-live review" />
            </Field>
          ) : opts.length ? (
            <Field label="Which one">
              <Select name="triggerValue" value={r.triggerValue ?? ""} onChange={(e) => setR({ ...r, triggerValue: e.target.value || null })}>
                <option value="">Any</option>
                {opts.map((o) => (
                  <option key={o} value={o}>
                    {valueLabel(r.trigger, o)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {t.timed && (
            <Field label="For at least (days)">
              <Input name="days" type="number" min={1} value={r.days ?? 7} onChange={(e) => setR({ ...r, days: Number(e.target.value) })} />
            </Field>
          )}
          <Field label="Only if the contact's status is">
            <Select name="onlyStatus" value={r.onlyStatus ?? ""} onChange={(e) => setR({ ...r, onlyStatus: e.target.value || null })}>
              <option value="">Any status</option>
              {CONTACT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Only if the contact has tag">
            <Input name="onlyTag" value={r.onlyTag ?? ""} onChange={(e) => setR({ ...r, onlyTag: e.target.value || null })} placeholder="optional" />
          </Field>
        </div>
      </div>

      <div className="rounded-lg bg-ink-850 p-3 ring-1 ring-ink-700">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">/ Then</span>
          <span className="text-[11px] text-zinc-500">{MERGE_HELP}</span>
        </div>
        <div className="space-y-2">
          {r.actions.map((a, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2 rounded-lg bg-ink-900 p-2 ring-1 ring-ink-700">
              <Field label={`Step ${i + 1}`} className="w-52">
                <Select value={a.kind} onChange={(e) => setAction(i, blankAction(e.target.value as ActionKind))}>
                  {(Object.keys(ACTION_LABELS) as ActionKind[]).map((k) => (
                    <option key={k} value={k}>
                      {ACTION_LABELS[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              {a.kind === "task" && (
                <>
                  <Field label="Task" className="min-w-56 flex-1">
                    <Input value={a.title} onChange={(e) => setAction(i, { ...a, title: e.target.value })} placeholder="e.g. Send contract to {company}" />
                  </Field>
                  <Field label="Type" className="w-28">
                    <Select value={a.taskType} onChange={(e) => setAction(i, { ...a, taskType: e.target.value as (typeof TASK_TYPES)[number] })}>
                      {TASK_TYPES.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Due in (days)" className="w-28">
                    <Input type="number" min={0} value={a.dueDays} onChange={(e) => setAction(i, { ...a, dueDays: Number(e.target.value) })} />
                  </Field>
                </>
              )}
              {a.kind === "status" && (
                <Field label="Status" className="w-44">
                  <Select value={a.status} onChange={(e) => setAction(i, { ...a, status: e.target.value as typeof a.status })}>
                    {CONTACT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {a.kind === "tag" && (
                <Field label="Tag" className="w-44">
                  <Input value={a.tag} onChange={(e) => setAction(i, { ...a, tag: e.target.value })} />
                </Field>
              )}
              {a.kind === "list" && (
                <Field label="Call list" className="w-56">
                  <Select value={a.listId || ""} onChange={(e) => setAction(i, { ...a, listId: Number(e.target.value) })}>
                    <option value="">Pick a list</option>
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {a.kind === "deal_stage" && (
                <Field label="Stage" className="w-44">
                  <Select value={a.stage} onChange={(e) => setAction(i, { ...a, stage: e.target.value as typeof a.stage })}>
                    {DEAL_STAGES.map((s) => (
                      <option key={s} value={s}>
                        {STAGE_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {a.kind === "note" && (
                <Field label="Note" className="min-w-56 flex-1">
                  <Input value={a.text} onChange={(e) => setAction(i, { ...a, text: e.target.value })} />
                </Field>
              )}
              {a.kind === "webhook" && (
                <>
                  <Field label="n8n webhook URL" className="min-w-56 flex-1">
                    <Input value={a.url} onChange={(e) => setAction(i, { ...a, url: e.target.value })} placeholder="https://…/webhook/…" />
                  </Field>
                  <label className="mb-2 flex items-center gap-1.5 text-xs text-zinc-400">
                    <input type="checkbox" checked={a.needsApproval === true} onChange={(e) => setAction(i, { ...a, needsApproval: e.target.checked })} />
                    Needs my OK
                  </label>
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mb-1"
                title="Remove step"
                onClick={() => setR({ ...r, actions: r.actions.filter((_, j) => j !== i) })}
              >
                <Icon name="trash" className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
        <Button type="button" size="sm" className="mt-2" onClick={() => setR({ ...r, actions: [...r.actions, blankAction("task")] })}>
          <Icon name="plus" className="size-3.5" /> Add step
        </Button>
      </div>

      {error && <p className="text-sm text-rose-300">{error}</p>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={pending}>
          {pending ? "Saving…" : r.id ? "Save rule" : "Create rule"}
        </Button>
        {onDone && r.id && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

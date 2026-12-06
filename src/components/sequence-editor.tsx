"use client";

import { useState, useTransition } from "react";
import type { SequenceStep } from "@/lib/sequence-defs";
import { saveSequence } from "@/lib/sequence-actions";
import { Button, Field, Input, Textarea } from "./ui";
import { Icon } from "./icons";

export function SequenceEditor({ id, name: initialName, steps: initialSteps, onDone }: { id: number | null; name?: string; steps?: SequenceStep[]; onDone?: () => void }) {
  const [name, setName] = useState(initialName ?? "");
  const [steps, setSteps] = useState<SequenceStep[]>(initialSteps ?? [{ days: 3, subject: "", body: "" }]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, s: Partial<SequenceStep>) => setSteps(steps.map((x, j) => (j === i ? { ...x, ...s } : x)));
  return (
    <div className="space-y-3 p-4">
      <Field label="Sequence name">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Preview follow-up" />
      </Field>
      {steps.map((s, i) => (
        <div key={i} className="space-y-2 rounded-lg bg-ink-850 p-3 ring-1 ring-ink-700">
          <div className="flex flex-wrap items-end gap-2">
            <Field label={i === 0 ? "Days after enrolling" : "Days after the previous email"} className="w-44">
              <Input type="number" min={0} value={s.days} onChange={(e) => set(i, { days: Number(e.target.value) })} />
            </Field>
            <Field label="Subject (blank = reply to the last one)" className="min-w-52 flex-1">
              <Input value={s.subject} onChange={(e) => set(i, { subject: e.target.value })} />
            </Field>
            <Button type="button" variant="ghost" size="sm" className="mb-1" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
              <Icon name="trash" className="size-3.5" />
            </Button>
          </div>
          <Textarea rows={5} value={s.body} onChange={(e) => set(i, { body: e.target.value })} placeholder="Hi {first}, …" />
        </div>
      ))}
      <p className="text-[11px] text-zinc-500">Merge fields: {"{first} {name} {company} {preview} {website} {issue}"}</p>
      {error && <p className="text-sm text-rose-300">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" size="sm" onClick={() => setSteps([...steps, { days: 4, subject: "", body: "" }])}>
          <Icon name="plus" className="size-3.5" /> Add email
        </Button>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveSequence(id, { name, steps });
              if (r.error) setError(r.error);
              else {
                setError(null);
                if (!id) {
                  setName("");
                  setSteps([{ days: 3, subject: "", body: "" }]);
                }
                onDone?.();
              }
            })
          }
        >
          {pending ? "Saving…" : id ? "Save" : "Create sequence"}
        </Button>
        {onDone && id && (
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export function SequenceEditToggle(props: { id: number; name: string; steps: SequenceStep[] }) {
  const [open, setOpen] = useState(false);
  if (open) return <SequenceEditor {...props} onDone={() => setOpen(false)} />;
  return (
    <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
      Edit emails
    </Button>
  );
}

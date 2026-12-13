"use client";

import { useMemo, useState, useTransition } from "react";
import { PLANS, type Plan } from "@/lib/constants";
import { CONTRACT_FIELDS, missingFields, fieldLabel, PLAN_CONTRACT_TEXT, signatureInfo, type ContractFields } from "@/lib/contract-defs";
import { saveContract } from "@/lib/contract-actions";
import { PLAN_INFO } from "@/lib/billing-defs";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { ContractPreview } from "./contract-preview";

type Props = {
  id: number;
  locked: boolean;
  initial: { title: string; plan: Plan; fields: ContractFields; body: string };
  meta: { status: string; sentAt: string | null; signedAt: string | null; signedName: string | null };
  defaultBody: string;
};

const GROUPS = [...new Set(CONTRACT_FIELDS.map((f) => f.group))];

export function ContractEditor({ id, locked, initial, meta, defaultBody }: Props) {
  const [title, setTitle] = useState(initial.title);
  const [plan, setPlan] = useState<Plan>(initial.plan);
  const [fields, setFields] = useState<ContractFields>(initial.fields);
  const [body, setBody] = useState(initial.body);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const missing = useMemo(() => missingFields(body, fields), [body, fields]);
  const sig = signatureInfo(
    { status: meta.status, sentAt: meta.sentAt ? new Date(meta.sentAt) : null, signedAt: meta.signedAt ? new Date(meta.signedAt) : null, signedName: meta.signedName },
    fields,
  );

  const set = (k: keyof ContractFields, v: string) => {
    setFields((f) => ({ ...f, [k]: v }));
    setDirty(true);
  };
  const save = () =>
    start(async () => {
      try {
        await saveContract(id, { title, plan, fields, body });
        setDirty(false);
        setMsg("Saved");
        setTimeout(() => setMsg(null), 2000);
      } catch (e) {
        setMsg(e instanceof Error ? e.message : "Could not save");
      }
    });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className="rounded-lg bg-ink-900/70 p-4 ring-1 ring-ink-700 backdrop-blur-md">
          <div className="os-label mb-3 text-zinc-100">/ Deal terms</div>
          <div className="space-y-3">
            <Field label="Contract name (only you see this)">
              <Input value={title} disabled={locked} onChange={(e) => (setTitle(e.target.value), setDirty(true))} />
            </Field>
            <Field label="Plan">
              <Select
                value={plan}
                disabled={locked}
                onChange={(e) => {
                  const p = e.target.value as Plan;
                  setPlan(p);
                  if (PLAN_CONTRACT_TEXT[p]) set("plan", PLAN_CONTRACT_TEXT[p]);
                  setDirty(true);
                }}
              >
                {PLANS.map((p) => (
                  <option key={p} value={p}>
                    {PLAN_INFO[p].label}
                    {PLAN_INFO[p].amount ? ` · $${PLAN_INFO[p].amount.toLocaleString()}${PLAN_INFO[p].interval === "monthly" ? "/mo" : " one-time"}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </section>

        {GROUPS.map((g) => (
          <section key={g} className="rounded-lg bg-ink-900/70 p-4 ring-1 ring-ink-700 backdrop-blur-md">
            <div className="os-label mb-3 text-zinc-100">/ {g}</div>
            <div className="grid grid-cols-2 gap-3">
              {CONTRACT_FIELDS.filter((f) => f.group === g).map((f) => {
                const empty = missing.includes(f.key);
                const wide = ["plan", "clientAddress", "providerAddress", "clientBusiness", "providerName"].includes(f.key);
                return (
                  <Field key={f.key} label={f.label + (empty ? " ·  needed" : "")} className={wide ? "col-span-2" : ""}>
                    <Input
                      value={fields[f.key] ?? ""}
                      placeholder={"hint" in f ? f.hint : ""}
                      disabled={locked}
                      onChange={(e) => set(f.key, e.target.value)}
                      className={empty ? "ring-amber-500/60" : ""}
                    />
                  </Field>
                );
              })}
            </div>
          </section>
        ))}

        <details className="rounded-lg bg-ink-900/70 ring-1 ring-ink-700 backdrop-blur-md">
          <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-200">
            <span className="os-label">/ Edit the wording</span>
            <span className="ml-2 text-xs text-zinc-500">change any clause for this client only</span>
          </summary>
          <div className="space-y-2 px-4 pb-4">
            <p className="text-xs text-zinc-500">
              <code># </code>title, <code>## </code>section, <code>- </code>bullet, <code>**bold**</code>, <code>{"{{field}}"}</code> fills from the boxes above, <code>[[signatures]]</code> places the signature block. Blank line between paragraphs.
            </p>
            <Textarea value={body} disabled={locked} onChange={(e) => (setBody(e.target.value), setDirty(true))} className="min-h-[420px] font-mono text-xs leading-relaxed" />
            {!locked && body !== defaultBody && (
              <Button type="button" size="sm" variant="ghost" onClick={() => (setBody(defaultBody), setDirty(true))}>
                Reset to the standard agreement
              </Button>
            )}
          </div>
        </details>

        {!locked && (
          <div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-full bg-ink-900/90 p-2 pl-4 ring-1 ring-ink-600 backdrop-blur-md">
            <span className="flex-1 text-xs text-zinc-400">
              {msg ?? (missing.length ? `${missing.length} blank: ${missing.slice(0, 3).map(fieldLabel).join(", ")}${missing.length > 3 ? "…" : ""}` : dirty ? "Unsaved changes" : "All fields filled")}
            </span>
            <Button type="button" variant="primary" onClick={save} disabled={pending || !dirty}>
              {pending ? "Saving…" : "Save →"}
            </Button>
          </div>
        )}
      </div>

      <div className="min-w-0">
        <div className="os-label mb-2 flex items-center justify-between text-zinc-400">
          <span>/ Preview (what the client gets as a PDF)</span>
          <span className="text-[11px] normal-case text-zinc-500">
            <span className="mr-1 inline-block size-2 rounded-sm bg-amber-300" /> blank field
          </span>
        </div>
        <ContractPreview body={body} fields={fields} sig={sig} />
      </div>
    </div>
  );
}

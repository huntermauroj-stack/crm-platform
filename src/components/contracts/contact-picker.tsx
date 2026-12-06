"use client";

import { useMemo, useState, useTransition } from "react";
import { createContract } from "@/lib/contract-actions";
import { Button, Input, cx } from "@/components/ui";

type Person = { id: number; name: string; company: string | null; status: string };

/** Type-to-search contact list for starting a contract. Newest contacts first. */
export function ContactPicker({ people }: { people: Person[] }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? people.filter((p) => `${p.name} ${p.company ?? ""}`.toLowerCase().includes(s)) : people;
    return list.slice(0, 60);
  }, [q, people]);
  const chosen = people.find((p) => p.id === picked);

  return (
    <div className="space-y-3 p-4">
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or business…" autoFocus />
      <ul className="os-scroll max-h-64 divide-y divide-ink-700/60 overflow-y-auto rounded-lg ring-1 ring-ink-700">
        {shown.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setPicked(p.id)}
              className={cx("flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm", picked === p.id ? "bg-accent-500/15 text-white" : "text-zinc-300 hover:bg-ink-850")}
            >
              <span className="min-w-0 truncate">
                {p.name}
                {p.company && <span className="text-zinc-500"> · {p.company}</span>}
              </span>
              <span className="shrink-0 text-[11px] text-zinc-500">{p.status.replace("_", " ")}</span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="px-3 py-3 text-xs text-zinc-500">No contact matches “{q}”.</li>}
      </ul>
      <p className="text-xs text-zinc-500">
        Rapport fills in the business, owner, email, phone, address and plan from the contact, their company and their latest deal. Your own details are remembered from the last contract.
      </p>
      <Button type="button" variant="primary" className="w-full" disabled={pending} onClick={() => start(() => createContract(picked))}>
        {pending ? "Building…" : chosen ? `Build contract for ${chosen.name} →` : "Build blank contract →"}
      </Button>
    </div>
  );
}

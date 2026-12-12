"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { logText, type TextOutcome } from "@/lib/text-actions";
import { Button } from "./ui";

export function TextCard({
  id, name, phone, tier, bio, initial,
}: { id: number; name: string; phone: string; tier: string; bio: string; initial: string }) {
  const [msg, setMsg] = useState(initial);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const done = (o: TextOutcome) => start(() => logText(id, o, msg));
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/contacts/${id}`} className="font-medium text-zinc-100 hover:underline">{name}</Link>
        <a href={`sms:${phone.replace(/\D/g, "")}`} className="font-mono text-xs text-zinc-400">{phone}</a>
        <span className="rounded bg-ink-700 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">Tier {tier}</span>
      </div>
      {bio && <p className="text-xs text-zinc-500">{bio}</p>}
      <textarea
        value={msg}
        onChange={(e) => setMsg(e.target.value)}
        rows={4}
        className="w-full rounded-lg bg-ink-900/80 px-3 py-2 text-sm text-zinc-100 ring-1 ring-inset ring-ink-600 focus:outline-none focus:ring-2 focus:ring-accent-500"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(msg);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy text"}
        </Button>
        <Button size="sm" disabled={pending} onClick={() => done("sent")}>Sent</Button>
        <Button size="sm" variant="success" disabled={pending} onClick={() => done("replied_interested")}>Replied: interested</Button>
        <Button size="sm" disabled={pending} onClick={() => done("replied_referral")}>Replied: knows someone</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => done("wrong_number")}>Wrong number</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => done("not_fit")}>Skip</Button>
      </div>
    </li>
  );
}

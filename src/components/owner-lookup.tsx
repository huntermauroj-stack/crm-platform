"use client";

import { useState, useTransition } from "react";
import { setOwnerName } from "@/lib/owner-actions";
import { Button, Card, Input } from "./ui";

/**
 * Helps find the owner's name for a business: copies the company name and opens the public NC records that list owners,
 * then saves the name you find. (Those sites block automated lookups, so this is one click per source instead.)
 */
export function OwnerLookup({ contactId, company, city }: { contactId: number; company: string; city: string | null }) {
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [source, setSource] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const q = encodeURIComponent(company);
  const loc = encodeURIComponent(city || "North Carolina");

  const SOURCES = [
    { label: "NC Secretary of State", hint: "LLC organizer and registered agent", url: "https://www.sosnc.gov/online_services/search/by_title/_Business_Registration" },
    { label: "NC General Contractors board", hint: "license holder name", url: "https://www.nclbgc.org/" },
    { label: "NC Plumbing, HVAC & Fire board", hint: "license holder name", url: "https://www.nclicensing.org/" },
    { label: "NC Electrical board", hint: "license holder name", url: "https://www.ncbeec.org/" },
    { label: "BBB", hint: "often lists the owner", url: `https://www.bbb.org/search?find_text=${q}&find_loc=${loc}` },
    { label: "Google", hint: "owner name search", url: `https://www.google.com/search?q=${encodeURIComponent(`"${company}" owner`)}` },
  ];

  const open = async (s: (typeof SOURCES)[number]) => {
    try {
      await navigator.clipboard.writeText(company);
      setCopied(s.label);
    } catch {
      setCopied(null);
    }
    setSource(s.label);
    window.open(s.url, "_blank", "noopener");
  };

  return (
    <Card title="Find the owner's name">
      <div className="space-y-3 p-4 text-sm">
        <p className="text-xs text-zinc-500">
          Each button copies &quot;{company}&quot; and opens a public record in your browser. Paste the name into their search, then save the owner below.
        </p>
        <div className="grid gap-1.5">
          {SOURCES.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => open(s)}
              className="flex items-baseline justify-between rounded-lg px-3 py-1.5 text-left ring-1 ring-ink-700 hover:bg-ink-850"
            >
              <span className="text-zinc-200">{s.label}</span>
              <span className="text-xs text-zinc-500">{copied === s.label ? "Name copied" : s.hint}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <Input value={first} onChange={(e) => setFirst(e.target.value)} placeholder="First name" aria-label="Owner first name" />
          <Input value={last} onChange={(e) => setLast(e.target.value)} placeholder="Last name" aria-label="Owner last name" />
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={pending || !first.trim()}
          onClick={() =>
            start(async () => {
              setErr(null);
              try {
                await setOwnerName({ contactId, firstName: first, lastName: last, source });
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e));
              }
            })
          }
        >
          Save owner
        </Button>
        {err && <p className="text-xs text-rose-300">{err}</p>}
      </div>
    </Card>
  );
}

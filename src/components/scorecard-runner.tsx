"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createScorecard } from "@/lib/scorecard-actions";
import { Button, Card, Field, Input } from "./ui";

export function ScorecardRunner({ defaults, contactId }: { defaults?: { name: string; trade: string; town: string; website: string }; contactId: number | null }) {
  const router = useRouter();
  const [name, setName] = useState(defaults?.name ?? "");
  const [trade, setTrade] = useState(defaults?.trade ?? "");
  const [town, setTown] = useState(defaults?.town ?? "");
  const [website, setWebsite] = useState(defaults?.website ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    setError(null);
    start(async () => {
      const r = await createScorecard({ name, trade, town, website, contactId });
      if (r.ok) router.push(`/scorecards/${r.id}`);
      else setError(r.error);
    });
  }

  return (
    <Card title="Run a scorecard">
      <div className="space-y-3 p-4">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Business name">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Smith Plumbing" />
          </Field>
          <Field label="Trade">
            <Input value={trade} onChange={(e) => setTrade(e.target.value)} placeholder="plumber" />
          </Field>
          <Field label="Town">
            <Input value={town} onChange={(e) => setTown(e.target.value)} placeholder="Monroe, NC" />
          </Field>
          <Field label="Website (optional, we look it up on Google if blank)">
            <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="smithplumbing.com" />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={pending || !name || !trade || !town} onClick={run}>
            {pending ? "Checking… about a minute" : "Run scorecard"}
          </Button>
          <span className="text-xs text-zinc-500">Reads public pages, Google Maps data and web search only. Never touches the site&apos;s security.</span>
        </div>
        {error && <p className="text-sm text-rose-300">{error}</p>}
      </div>
    </Card>
  );
}

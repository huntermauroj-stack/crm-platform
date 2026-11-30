"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { addFoundLeads, findLeads, type FindResult, type FoundLead } from "@/lib/lead-finder-actions";
import type { SiteStatus } from "@/lib/site-check";
import { Badge, Button, Card, Field, Input, Select } from "./ui";
import { Icon } from "./icons";

const KINDS: { id: SiteStatus; label: string; color: string }[] = [
  { id: "none", label: "No website", color: "bg-rose-500/15 text-rose-300" },
  { id: "broken", label: "Broken website", color: "bg-orange-500/15 text-orange-300" },
  { id: "social", label: "Social media only", color: "bg-amber-500/15 text-amber-300" },
  { id: "free", label: "Free/basic site", color: "bg-yellow-500/15 text-yellow-300" },
  { id: "outdated", label: "Outdated / no HTTPS", color: "bg-sky-500/15 text-sky-300" },
  { id: "unknown", label: "Couldn't check", color: "bg-zinc-500/15 text-zinc-300" },
  { id: "ok", label: "Working website", color: "bg-emerald-500/15 text-emerald-300" },
];
const color = (s: SiteStatus) => KINDS.find((k) => k.id === (s === "no_https" ? "outdated" : s))?.color ?? "";
const label = (s: SiteStatus) => KINDS.find((k) => k.id === (s === "no_https" ? "outdated" : s))?.label ?? s;

const TRADES = ["plumber", "roofer", "HVAC contractor", "electrician", "painter", "pressure washing", "tree service", "landscaper", "handyman", "drywall contractor", "fence contractor", "concrete contractor", "garage door repair", "pest control", "remodeling contractor"];

export function LeadFinder({ lists }: { lists: { id: number; name: string }[] }) {
  const [trade, setTrade] = useState("plumber");
  const [cities, setCities] = useState("Charlotte, NC\nConcord, NC\nGastonia, NC");
  const [limit, setLimit] = useState(60);
  const [minReviews, setMinReviews] = useState(3);
  const [ncOnly, setNcOnly] = useState(true);
  const [include, setInclude] = useState<Set<SiteStatus>>(new Set(["none", "broken", "social", "free", "outdated"]));
  const [result, setResult] = useState<FindResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [listChoice, setListChoice] = useState("new");
  const [newList, setNewList] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string; listId?: number | null } | null>(null);
  const [searching, startSearch] = useTransition();
  const [adding, startAdd] = useTransition();

  const cityList = cities.split(/\n|;/).map((c) => c.trim()).filter(Boolean);
  const estimate = cityList.length * limit;

  const search = () =>
    startSearch(async () => {
      setMsg(null);
      setResult(null);
      try {
        const r = await findLeads({ trade, cities: cityList, limitPerCity: limit, minReviews, ncPhonesOnly: ncOnly, include: [...include] });
        setResult(r);
        setSelected(new Set(r.leads.map((l) => l.key)));
        setNewList(`${trade[0].toUpperCase()}${trade.slice(1)}s: ${cityList.map((c) => c.split(",")[0]).join(", ")}`.slice(0, 80));
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    });

  const chosen = useMemo(() => (result?.leads ?? []).filter((l) => selected.has(l.key)), [result, selected]);

  const add = () =>
    startAdd(async () => {
      try {
        const r = await addFoundLeads({
          leads: chosen,
          listId: listChoice === "new" || listChoice === "none" ? null : Number(listChoice),
          newListName: listChoice === "new" ? newList : undefined,
        });
        setMsg({ ok: true, text: `Added ${r.created} new contact${r.created === 1 ? "" : "s"}${r.skipped ? `, ${r.skipped} were already in Rapport` : ""}.`, listId: r.listId });
        setResult((prev) => (prev ? { ...prev, leads: prev.leads.filter((l) => !selected.has(l.key)) } : prev));
        setSelected(new Set());
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    });

  const toggle = (k: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3">
            <Field label="Trade">
              <Input value={trade} onChange={(e) => setTrade(e.target.value)} list="trades" placeholder="plumber" />
              <datalist id="trades">
                {TRADES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Results per city">
                <Input type="number" min={10} max={200} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
              </Field>
              <Field label="Minimum reviews">
                <Input type="number" min={0} value={minReviews} onChange={(e) => setMinReviews(Number(e.target.value))} />
              </Field>
            </div>
          </div>
          <Field label="Cities (one per line)">
            <textarea
              value={cities}
              onChange={(e) => setCities(e.target.value)}
              rows={5}
              className="w-full rounded-lg bg-ink-850 px-3 py-2 text-sm text-zinc-100 ring-1 ring-inset ring-ink-700 focus:outline-none focus:ring-accent-500"
            />
          </Field>
          <div className="space-y-2 text-sm">
            <div className="text-xs font-medium text-zinc-400">Show businesses with</div>
            {KINDS.map((k) => (
              <label key={k.id} className="flex items-center gap-2 text-zinc-300">
                <input
                  type="checkbox"
                  checked={include.has(k.id)}
                  onChange={() =>
                    setInclude((s) => {
                      const n = new Set(s);
                      if (n.has(k.id)) n.delete(k.id);
                      else n.add(k.id);
                      return n;
                    })
                  }
                />
                {k.label}
              </label>
            ))}
            <label className="flex items-center gap-2 pt-1 text-zinc-300">
              <input type="checkbox" checked={ncOnly} onChange={(e) => setNcOnly(e.target.checked)} />
              Skip out-of-state phone numbers
            </label>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={search} disabled={searching || !trade.trim() || !cityList.length}>
            <Icon name="search" /> {searching ? "Searching Google Maps and checking websites…" : "Find leads"}
          </Button>
          <span className="text-xs text-zinc-500">
            Pulls up to {estimate} businesses from Outscraper. Already-in-Rapport and junk listings are skipped automatically. Takes 1 to 3 minutes.
          </span>
        </div>
        {msg && (
          <p className={`mt-3 text-sm ${msg.ok ? "text-emerald-300" : "text-rose-300"}`}>
            {msg.text}{" "}
            {msg.ok && msg.listId && (
              <Link href={`/lists/${msg.listId}`} className="text-accent-300 underline">
                Open the call list
              </Link>
            )}
          </p>
        )}
      </Card>

      {result && (
        <Card
          title={`${result.leads.length} leads found (from ${result.raw} Google Maps listings)`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select value={listChoice} onChange={(e) => setListChoice(e.target.value)} className="!w-48 !py-1">
                <option value="new">New call list…</option>
                <option value="none">Don&apos;t add to a list</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
              {listChoice === "new" && <Input value={newList} onChange={(e) => setNewList(e.target.value)} className="!w-56 !py-1" aria-label="New list name" />}
              <Button variant="primary" size="sm" onClick={add} disabled={adding || !chosen.length}>
                <Icon name="plus" /> {adding ? "Adding…" : `Add ${chosen.length} to Rapport`}
              </Button>
            </div>
          }
        >
          {Object.keys(result.dropped).length > 0 && (
            <p className="border-b border-ink-700 px-4 py-2 text-xs text-zinc-500">
              Skipped:{" "}
              {Object.entries(result.dropped)
                .sort((a, b) => b[1] - a[1])
                .map(([why, n]) => `${n} ${why.toLowerCase()}`)
                .join(" · ")}
            </p>
          )}
          {result.leads.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-ink-700 text-left text-xs font-medium text-zinc-500">
                    <th className="w-10 px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={selected.size === result.leads.length}
                        onChange={() => setSelected(selected.size === result.leads.length ? new Set() : new Set(result.leads.map((l) => l.key)))}
                      />
                    </th>
                    <th className="px-2 py-2.5">Business</th>
                    <th className="px-2 py-2.5">Phone</th>
                    <th className="px-2 py-2.5">Google</th>
                    <th className="px-2 py-2.5">Website</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-700/60">
                  {result.leads.map((l: FoundLead) => (
                    <tr key={l.key} className="align-top hover:bg-ink-850/60">
                      <td className="px-4 py-2.5">
                        <input type="checkbox" checked={selected.has(l.key)} onChange={() => toggle(l.key)} />
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="font-medium text-zinc-100">{l.name}</div>
                        <div className="text-xs text-zinc-500">
                          {l.category} · {l.address || [l.city, l.state].filter(Boolean).join(", ")}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-zinc-300">{l.phone}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-zinc-300">
                        {l.rating != null ? `${l.rating}★` : "–"} <span className="text-xs text-zinc-500">({l.reviews})</span>
                      </td>
                      <td className="px-2 py-2.5">
                        <Badge className={color(l.siteStatus)}>{label(l.siteStatus)}</Badge>
                        <div className="mt-0.5 max-w-sm text-xs text-zinc-500">
                          {l.site ? <span className="break-all text-zinc-400">{l.site.replace(/^https?:\/\//, "")} · </span> : null}
                          {l.siteStatus !== "none" && l.issue}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-4 py-6 text-sm text-zinc-500">Nothing new matched. Try more cities, another trade, or include more website types.</p>
          )}
        </Card>
      )}
    </div>
  );
}

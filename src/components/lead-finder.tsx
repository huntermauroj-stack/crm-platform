"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { addFoundLeads, findLeads, saveSkipList, type FindResult, type FoundLead } from "@/lib/lead-finder-actions";
import { MAX_QUERIES } from "@/lib/lead-finder-limits";
import { MARKET_REGIONS, TRADE_GROUPS } from "@/lib/markets-data";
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

const TRADES = [...TRADE_GROUPS.A, ...TRADE_GROUPS.B, ...TRADE_GROUPS.C, "pest control", "remodeling contractor"];

/** Builds a CSV of the results for email finding or the lead-needs research. */
function toCsv(rows: FoundLead[]) {
  const head = ["Company", "Phone", "Category", "Address", "City", "State", "Rating", "Reviews", "Newest review", "Website", "Website status", "Issue", "Google Maps", "Place ID"];
  const esc = (v: unknown) => {
    const t = v == null ? "" : String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const body = rows.map((l) =>
    [l.name, l.phone, l.category, l.address, l.city, l.state, l.rating, l.reviews, l.lastReview?.slice(0, 10), l.site, label(l.siteStatus), l.issue, l.mapsUrl, l.placeId].map(esc).join(","),
  );
  return [head.join(","), ...body].join("\r\n");
}

export function LeadFinder({ lists, skipCount }: { lists: { id: number; name: string }[]; skipCount: number }) {
  const [trade, setTrade] = useState("roofer, plumber");
  const [cities, setCities] = useState(MARKET_REGIONS[0].towns.join("\n"));
  const [region, setRegion] = useState(MARKET_REGIONS[0].id);
  const [limit, setLimit] = useState(40);
  const [minReviews, setMinReviews] = useState(10);
  const [minRating, setMinRating] = useState(4);
  const [recent, setRecent] = useState(true);
  const [ncOnly, setNcOnly] = useState(true);
  const [skipText, setSkipText] = useState("");
  const [skipMsg, setSkipMsg] = useState<string | null>(null);
  const [savingSkip, startSkip] = useTransition();
  const [include, setInclude] = useState<Set<SiteStatus>>(new Set(["none", "broken", "social", "free", "outdated"]));
  const [result, setResult] = useState<FindResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [listChoice, setListChoice] = useState("new");
  const [newList, setNewList] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string; listId?: number | null } | null>(null);
  const [searching, startSearch] = useTransition();
  const [adding, startAdd] = useTransition();

  const cityList = cities.split(/\n|;/).map((c) => c.trim()).filter(Boolean);
  const tradeList = trade.split(/,|;|\n/).map((t) => t.trim()).filter(Boolean);
  const queryCount = tradeList.length * cityList.length;
  const estimate = queryCount * limit;
  const tooMany = queryCount > MAX_QUERIES;

  const pickRegion = (id: string) => {
    setRegion(id);
    const r = MARKET_REGIONS.find((m) => m.id === id);
    if (r) setCities(r.towns.join("\n"));
  };

  const saveSkip = (mode: "add" | "replace") =>
    startSkip(async () => {
      const r = await saveSkipList(skipText, mode);
      setSkipMsg(`${r.added} new number${r.added === 1 ? "" : "s"} added. Lead Finder now skips ${r.total} phone numbers.`);
      setSkipText("");
    });

  const exportCsv = () => {
    if (!result) return;
    const rows = result.leads.filter((l) => selected.has(l.key));
    const blob = new Blob([toCsv(rows.length ? rows : result.leads)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `lead-finder-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const search = () =>
    startSearch(async () => {
      setMsg(null);
      setResult(null);
      try {
        const r = await findLeads({
          trades: tradeList,
          cities: cityList,
          limitPerCity: limit,
          minReviews,
          minRating,
          localPhonesOnly: ncOnly,
          recentReviewMonths: recent ? 12 : 0,
          include: [...include],
        });
        setResult(r);
        setSelected(new Set(r.leads.map((l) => l.key)));
        const where = MARKET_REGIONS.find((m) => m.id === region && m.towns.join("\n") === cities)?.label ?? cityList.map((c) => c.split(",")[0]).join(", ");
        setNewList(`${tradeList.join(", ")}: ${where}`.slice(0, 80));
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
            <Field label="Trades (comma between each)">
              <Input value={trade} onChange={(e) => setTrade(e.target.value)} list="trades" placeholder="roofer, plumber" />
              <datalist id="trades">
                {TRADES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </Field>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(["A", "B", "C"] as const).map((g) => (
                <button key={g} type="button" onClick={() => setTrade(TRADE_GROUPS[g].join(", "))} className="rounded-md bg-ink-850 px-2 py-1 text-zinc-300 ring-1 ring-ink-700 hover:text-zinc-100">
                  Group {g}: {TRADE_GROUPS[g].slice(0, 2).join(", ")}…
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Results per search">
                <Input type="number" min={10} max={200} value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
              </Field>
              <Field label="Min. reviews">
                <Input type="number" min={0} value={minReviews} onChange={(e) => setMinReviews(Number(e.target.value))} />
              </Field>
              <Field label="Min. stars">
                <Input type="number" min={0} max={5} step={0.1} value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} />
              </Field>
            </div>
          </div>
          <div className="space-y-2">
          <Field label="Market">
            <Select value={region} onChange={(e) => pickRegion(e.target.value)}>
              {[1, 2, 3, 4].map((t) => (
                <optgroup key={t} label={["", "Tier 1: Charlotte ring", "Tier 2: rest of the Carolinas", "Tier 3: Southeast (Eastern time)", "Tier 4: farther Eastern time"][t]}>
                  {MARKET_REGIONS.filter((m) => m.tier === t).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.towns.length} towns, {m.drive})
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="Cities (one per line, edit freely)">
            <textarea
              value={cities}
              onChange={(e) => setCities(e.target.value)}
              rows={5}
              className="w-full rounded-lg bg-ink-850 px-3 py-2 text-sm text-zinc-100 ring-1 ring-inset ring-ink-700 focus:outline-none focus:ring-accent-500"
            />
          </Field>
          </div>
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
              Skip toll-free and out-of-area phone numbers
            </label>
            <label className="flex items-start gap-2 text-zinc-300">
              <input type="checkbox" className="mt-1" checked={recent} onChange={(e) => setRecent(e.target.checked)} />
              <span>
                Must have a Google review in the last 12 months
                <span className="block text-xs text-zinc-500">Checks only the leads left after the free filters (1 Outscraper review each, 500 free a month).</span>
              </span>
            </label>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={search} disabled={searching || !tradeList.length || !cityList.length || tooMany}>
            <Icon name="search" /> {searching ? "Searching Google Maps and checking websites…" : "Find leads"}
          </Button>
          <span className="text-xs text-zinc-500">
            {tooMany
              ? `${queryCount} searches is over the ${MAX_QUERIES} per run limit. Use fewer trades or cities.`
              : `${queryCount} searches, up to ${estimate.toLocaleString()} businesses (about $${((estimate * 0.6 * 3) / 1000).toFixed(2)} after the 500 free). Already-in-Rapport, skip-list and junk listings are dropped automatically. Takes 2 to 15 minutes.`}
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
          title={`${result.leads.length} leads found (from ${result.raw} Google Maps listings, ${result.queries} searches)`}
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
              <Button size="sm" onClick={exportCsv} disabled={!result.leads.length}>
                Export CSV
              </Button>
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
                    <th className="px-2 py-2.5">Newest review</th>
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
                      <td className="whitespace-nowrap px-2 py-2.5 text-xs text-zinc-400">
                        {l.lastReview ? new Date(l.lastReview).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "–"}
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

      <Card title={`Skip list (${skipCount} phone numbers)`}>
        <div className="space-y-2 p-4 text-sm text-zinc-300">
          <p className="text-xs text-zinc-500">
            Leads you already have outside Rapport (old sheets, email lists). Paste any CSV or text, or pick a file: every phone number in it is skipped in future searches.
            Contacts already in Rapport are skipped automatically.
          </p>
          <textarea
            value={skipText}
            onChange={(e) => setSkipText(e.target.value)}
            rows={3}
            placeholder="Paste a CSV or a list of phone numbers"
            className="w-full rounded-lg bg-ink-850 px-3 py-2 text-xs text-zinc-100 ring-1 ring-inset ring-ink-700 focus:outline-none focus:ring-accent-500"
          />
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="text-xs text-zinc-400"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setSkipText(await f.text());
              }}
            />
            <Button size="sm" variant="primary" onClick={() => saveSkip("add")} disabled={savingSkip || !skipText.trim()}>
              Add to skip list
            </Button>
            <Button size="sm" onClick={() => saveSkip("replace")} disabled={savingSkip || !skipText.trim()}>
              Replace skip list
            </Button>
            {skipMsg && <span className="text-xs text-emerald-300">{skipMsg}</span>}
          </div>
        </div>
      </Card>
    </div>
  );
}

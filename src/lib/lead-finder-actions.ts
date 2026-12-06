"use server";

import { logActivity } from "./agent-feed";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { contacts, lists } from "@/db/schema";
import { readConfig, writeConfig } from "./config";
import { importContacts } from "./import-action";
import { formatPhone, phoneKey } from "./phone";
import { MAX_QUERIES } from "./lead-finder-limits";
import { TOLL_FREE, isLocalAreaCode, stateCode } from "./area-codes";
import { newestReviewDates, searchMaps, type MapsPlace } from "./outscraper";
import { checkSites, SITE_LABELS, SITE_TAGS, type SiteStatus } from "./site-check";

export type FoundLead = {
  key: string;
  placeId: string | null;
  name: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  category: string;
  rating: number | null;
  reviews: number;
  /** ISO date of the newest Google review, when the recent-review check ran. */
  lastReview: string | null;
  site: string | null;
  siteStatus: SiteStatus;
  issue: string;
  mapsUrl: string | null;
};

export type FindResult = { leads: FoundLead[]; raw: number; queries: number; dropped: Record<string, number> };

export async function saveOutscraperKey(formData: FormData) {
  const key = String(formData.get("key") ?? "").trim();
  writeConfig({ outscraperApiKey: key || undefined });
  revalidatePath("/leads");
  revalidatePath("/settings");
}

/** Saves a "skip these" list: every US phone number found in the pasted or uploaded text (any CSV works). */
export async function saveSkipList(text: string, mode: "add" | "replace") {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?:\+?1[\s.-]?)?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})(?!\d)/g)) found.add(`${m[1]}${m[2]}${m[3]}`);
  const prev = mode === "add" ? readConfig().leadSkipPhones ?? [] : [];
  const all = [...new Set([...prev, ...found])];
  writeConfig({ leadSkipPhones: all });
  revalidatePath("/leads");
  return { added: all.length - prev.length, total: all.length };
}

/**
 * Searches Google Maps (via Outscraper) for each trade in each city, cleans out junk, skips businesses already in Rapport
 * or on your skip list, checks every website, and (optionally) checks for a Google review in the last N months.
 */
export async function findLeads(input: {
  trades: string[];
  cities: string[];
  limitPerCity: number;
  minReviews: number;
  minRating: number;
  localPhonesOnly: boolean;
  recentReviewMonths: number;
  include: SiteStatus[];
}): Promise<FindResult> {
  const trades = [...new Set(input.trades.map((t) => t.trim()).filter(Boolean))];
  const cities = [...new Set(input.cities.map((c) => c.trim()).filter(Boolean))];
  if (!trades.length) throw new Error("Type a trade, like plumber or roofer.");
  if (!cities.length) throw new Error("Add at least one city.");
  const queries = trades.flatMap((t) => cities.map((c) => `${t}, ${c}`));
  if (queries.length > MAX_QUERIES)
    throw new Error(`That's ${queries.length} searches (${trades.length} trades × ${cities.length} cities). Keep it to ${MAX_QUERIES} per run: fewer trades or cities.`);
  const limit = Math.max(10, Math.min(200, Math.round(input.limitPerCity) || 40));
  const places = await searchMaps(queries, limit);

  const dropped: Record<string, number> = {};
  const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);

  const existing = new Set<string>();
  for (const c of await db.select({ phone: contacts.phone, mobile: contacts.mobile }).from(contacts)) {
    for (const p of [c.phone, c.mobile]) {
      const k = phoneKey(p);
      if (k) existing.add(k);
    }
  }
  const skip = new Set(readConfig().leadSkipPhones ?? []);
  const searchedStates = [...new Set(cities.map((c) => stateCode(c.split(",")[1])).filter(Boolean))];
  const cityWords = cities.map((c) => c.split(",")[0].trim().toLowerCase()).filter((w) => w.length > 2);
  // "Payless Plumber Matthews NC": names that end in a state are almost always lead-gen listings.
  const stateWords = new RegExp(`[\\s,](${[...new Set([...searchedStates, "NC", "SC"])].join("|")})\\.?$|North Carolina|South Carolina`);
  const seen = new Set<string>();
  const kept: MapsPlace[] = [];
  for (const p of places) {
    const k = phoneKey(p.phone);
    const name = (p.name ?? "").trim();
    const lower = name.toLowerCase();
    const st = stateCode(p.state || p.us_state);
    if (!k) drop("No phone number");
    else if (seen.has(k)) drop("Duplicate listing");
    else if (existing.has(k)) drop("Already in Rapport");
    else if (skip.has(k)) drop("On your skip list");
    else if (p.business_status && !/operational/i.test(p.business_status)) drop("Closed on Google");
    else if (TOLL_FREE.includes(k.slice(0, 3))) drop("Toll-free number (likely a lead-gen service)");
    else if (/^[01]/.test(k) || /^\d{3}555/.test(k)) drop("Phone number isn't a real US number");
    else if ((p.reviews ?? 0) < input.minReviews) drop(`Fewer than ${input.minReviews} reviews`);
    else if (input.minRating > 0 && (p.rating ?? 0) < input.minRating) drop(`Rated under ${input.minRating} stars`);
    else if (input.localPhonesOnly && !isLocalAreaCode(k, [...new Set([st, ...searchedStates].filter(Boolean))]))
      drop("Out-of-area phone (likely a lead-gen service)");
    else if (stateWords.test(name) || cityWords.some((w) => lower.endsWith(` ${w}`) || lower.includes(` ${w} ${(st || "nc").toLowerCase()}`)))
      drop("Name stuffed with a city (likely a lead-gen service)");
    else {
      seen.add(k);
      kept.push(p);
      continue;
    }
    if (k) seen.add(k);
  }

  const checks = await checkSites(kept, (p) => p.site);
  const want = new Set(input.include);
  const leads: FoundLead[] = [];
  kept.forEach((p, i) => {
    const c = checks[i];
    // "No HTTPS" and "outdated" are one filter in the UI.
    const status = c.status === "no_https" ? "outdated" : c.status;
    if (!want.has(status)) {
      drop(status === "ok" ? "Has a working website" : `${SITE_LABELS[status]} (not selected)`);
      return;
    }
    leads.push({
      key: p.place_id || p.google_id || phoneKey(p.phone)!,
      placeId: p.place_id || p.google_id || null,
      name: p.name!.trim(),
      phone: formatPhone(p.phone),
      address: p.full_address || [p.street, p.city, p.state].filter(Boolean).join(", "),
      city: p.city ?? "",
      state: stateCode(p.state || p.us_state),
      category: p.category || p.type || trades[0],
      rating: p.rating ?? null,
      reviews: p.reviews ?? 0,
      lastReview: null,
      site: c.url,
      siteStatus: c.status,
      issue: c.issue,
      mapsUrl: p.location_link ?? null,
    });
  });

  let final = leads;
  const months = Math.round(input.recentReviewMonths);
  if (months > 0 && leads.length) {
    // Only the leads that survived every free filter get the (paid after 500/month) review lookup.
    const dates = await newestReviewDates(leads.map((l) => l.placeId).filter((x): x is string => !!x));
    const cutoff = Date.now() - months * 30.44 * 86_400_000;
    final = [];
    for (const l of leads) {
      if (!l.placeId || !dates.has(l.placeId)) {
        final.push(l); // couldn't check; keep it rather than lose a good lead
        continue;
      }
      const d = dates.get(l.placeId);
      if (!d || d.getTime() < cutoff) {
        drop(`No Google review in the last ${months} months (may be inactive)`);
        continue;
      }
      final.push({ ...l, lastReview: d.toISOString() });
    }
  }
  final.sort((a, b) => b.reviews - a.reviews);
  return { leads: final, raw: places.length, queries: queries.length, dropped };
}

/** Adds chosen leads as contacts (owner name unknown for now) and, if asked, to a call list. */
export async function addFoundLeads(input: { leads: FoundLead[]; listId?: number | null; newListName?: string; tag?: string }) {
  let listId = input.listId ?? null;
  if (!listId && input.newListName?.trim()) {
    const [row] = await db.insert(lists).values({ name: input.newListName.trim() }).returning({ id: lists.id });
    listId = row.id;
  }
  const stamp = new Date().toISOString().slice(0, 10);
  const rows = input.leads.map((l) => {
    const trade = l.category.toLowerCase();
    const notes = [
      `Lead type: ${SITE_LABELS[l.siteStatus]} (${l.issue})`,
      l.site ? `Current website: ${l.site.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : null,
      l.rating != null ? `Google: ${l.rating} stars, ${l.reviews} reviews` : null,
      l.lastReview ? `Newest Google review: ${new Date(l.lastReview).toLocaleDateString("en-US", { month: "short", year: "numeric" })}` : null,
      l.mapsUrl ? `Google Maps: ${l.mapsUrl}` : null,
      `Found with Lead Finder on ${stamp}`,
    ]
      .filter(Boolean)
      .join("\n");
    return {
      fullName: "Owner",
      title: "Owner (name not found yet)",
      phone: l.phone,
      location: l.address || [l.city, l.state].filter(Boolean).join(", "),
      companyName: l.name,
      companyDomain: l.site ?? undefined,
      companyIndustry: l.category,
      status: "prospect",
      tags: [SITE_TAGS[l.siteStatus], trade, input.tag || "lead-finder"].filter(Boolean).join(", "),
      notes,
    };
  });
  const result = await importContacts(rows, { source: "Lead Finder (Google Maps)", listId });
  await logActivity({
    department: "Lead Finder",
    job: "Google Maps pull",
    text: `Added ${result.created} new lead${result.created === 1 ? "" : "s"} from Google Maps${listId ? " to a call list" : ""}`,
    result: `${result.created} added`,
    link: listId ? `/lists/${listId}` : "/contacts",
  });
  revalidatePath("/", "layout");
  return { ...result, listId };
}

"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { contacts, lists } from "@/db/schema";
import { writeConfig } from "./config";
import { importContacts } from "./import-action";
import { NC_AREA_CODES, formatPhone, phoneKey } from "./phone";
import { searchMaps, type MapsPlace } from "./outscraper";
import { checkSites, SITE_LABELS, SITE_TAGS, type SiteStatus } from "./site-check";

export type FoundLead = {
  key: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  category: string;
  rating: number | null;
  reviews: number;
  site: string | null;
  siteStatus: SiteStatus;
  issue: string;
  mapsUrl: string | null;
};

export type FindResult = { leads: FoundLead[]; raw: number; dropped: Record<string, number> };

export async function saveOutscraperKey(formData: FormData) {
  const key = String(formData.get("key") ?? "").trim();
  writeConfig({ outscraperApiKey: key || undefined });
  revalidatePath("/leads");
  revalidatePath("/settings");
}

const STATE_NAMES: Record<string, string> = { "north carolina": "NC", "south carolina": "SC" };

function stateOf(p: MapsPlace) {
  const s = (p.state || p.us_state || "").trim();
  return STATE_NAMES[s.toLowerCase()] ?? s.toUpperCase();
}

/**
 * Searches Google Maps (via Outscraper) for a trade in each city, cleans out junk, skips businesses already in Rapport,
 * and checks every website. Returns only the kinds of leads you asked for.
 */
export async function findLeads(input: {
  trade: string;
  cities: string[];
  limitPerCity: number;
  minReviews: number;
  ncPhonesOnly: boolean;
  include: SiteStatus[];
}): Promise<FindResult> {
  const trade = input.trade.trim();
  const cities = input.cities.map((c) => c.trim()).filter(Boolean).slice(0, 10);
  if (!trade) throw new Error("Type a trade, like plumber or roofer.");
  if (!cities.length) throw new Error("Add at least one city.");
  const limit = Math.max(10, Math.min(200, Math.round(input.limitPerCity) || 50));
  const places = await searchMaps(cities.map((c) => `${trade}, ${c}`), limit);

  const dropped: Record<string, number> = {};
  const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);

  const existing = new Set<string>();
  for (const c of await db.select({ phone: contacts.phone, mobile: contacts.mobile }).from(contacts)) {
    for (const p of [c.phone, c.mobile]) {
      const k = phoneKey(p);
      if (k) existing.add(k);
    }
  }
  const cityWords = cities.map((c) => c.split(",")[0].trim().toLowerCase()).filter((w) => w.length > 2);
  const seen = new Set<string>();
  const kept: MapsPlace[] = [];
  for (const p of places) {
    const k = phoneKey(p.phone);
    const name = (p.name ?? "").trim();
    if (!k) drop("No phone number");
    else if (seen.has(k)) drop("Duplicate listing");
    else if (existing.has(k)) drop("Already in Rapport");
    else if (p.business_status && !/operational/i.test(p.business_status)) drop("Closed on Google");
    else if ((p.reviews ?? 0) < input.minReviews) drop(`Fewer than ${input.minReviews} reviews`);
    else if (input.ncPhonesOnly && !NC_AREA_CODES.includes(k.slice(0, 3))) drop("Out-of-state phone (likely a lead-gen service)");
    else if (/\b(NC|N\.C\.|North Carolina)\b/.test(name) || cityWords.some((w) => name.toLowerCase().endsWith(` ${w}`) || name.toLowerCase().includes(` ${w} nc`)))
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
      name: p.name!.trim(),
      phone: formatPhone(p.phone),
      address: p.full_address || [p.street, p.city, p.state].filter(Boolean).join(", "),
      city: p.city ?? "",
      state: stateOf(p),
      category: p.category || p.type || trade,
      rating: p.rating ?? null,
      reviews: p.reviews ?? 0,
      site: c.url,
      siteStatus: c.status,
      issue: c.issue,
      mapsUrl: p.location_link ?? null,
    });
  });
  leads.sort((a, b) => b.reviews - a.reviews);
  return { leads, raw: places.length, dropped };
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
  revalidatePath("/", "layout");
  return { ...result, listId };
}

import "server-only";
import { readConfig, writeConfig } from "./config";

/** One Google Maps listing as Outscraper returns it (only the fields Rapport uses). */
export type MapsPlace = {
  name?: string;
  place_id?: string;
  google_id?: string;
  phone?: string | null;
  site?: string | null;
  full_address?: string | null;
  street?: string | null;
  city?: string | null;
  state?: string | null;
  us_state?: string | null;
  postal_code?: string | null;
  rating?: number | null;
  reviews?: number | null;
  type?: string | null;
  category?: string | null;
  subtypes?: string | null;
  business_status?: string | null;
  location_link?: string | null;
  owner_title?: string | null;
  photos_count?: number | null;
  working_hours?: unknown;
  description?: string | null;
  about?: Record<string, unknown> | null;
  verified?: boolean | null;
};

type OutscraperResponse = { id?: string; status?: string; results_location?: string; data?: unknown; errorMessage?: string; error?: string };

const API = process.env.OUTSCRAPER_API_BASE || "https://api.app.outscraper.com";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function outscraperKey() {
  return readConfig().outscraperApiKey || process.env.OUTSCRAPER_API_KEY || undefined;
}

async function call(url: string, key: string): Promise<OutscraperResponse> {
  const res = await fetch(url, { headers: { "X-API-KEY": key, Accept: "application/json" }, cache: "no-store" });
  const text = await res.text();
  let body: OutscraperResponse = {};
  try {
    body = JSON.parse(text);
  } catch {
    // fall through to the status check
  }
  if (res.status === 401 || res.status === 403) throw new Error("Outscraper didn't accept your API key. Check it on the Lead Finder page.");
  if (res.status === 402) throw new Error("Your Outscraper balance is used up. Add credit at app.outscraper.com, then try again.");
  if (!res.ok) throw new Error(`Outscraper error ${res.status}: ${body.errorMessage || body.error || text.slice(0, 200)}`);
  return body;
}

/**
 * Runs one Google Maps search per query ("plumber, Charlotte, NC") and returns the listings, flattened.
 * Uses Outscraper's async mode and polls, because big searches outlast a single HTTP request.
 */
export async function searchMaps(queries: string[], limitPerQuery: number, onProgress?: (msg: string) => void): Promise<MapsPlace[]> {
  const key = outscraperKey();
  if (!key) throw new Error("Add your Outscraper API key first.");
  const p = new URLSearchParams({ limit: String(limitPerQuery), language: "en", region: "US", async: "true", dropDuplicates: "true" });
  for (const q of queries) p.append("query", q);
  let body = await call(`${API}/maps/search-v3?${p}`, key);
  const started = Date.now();
  while (body.status && body.status.toLowerCase() === "pending") {
    if (Date.now() - started > 30 * 60_000) throw new Error("Outscraper is taking longer than 30 minutes. Try fewer cities or trades, or a smaller limit.");
    onProgress?.("Waiting for Google Maps results…");
    await sleep(4000);
    body = await call(body.results_location || `${API}/requests/${body.id}`, key);
  }
  if (body.status && !/success/i.test(body.status)) throw new Error(`Outscraper search failed (${body.status}).`);
  const data = Array.isArray(body.data) ? body.data : [];
  const places = (data.every(Array.isArray) ? (data as unknown[][]).flat() : data) as MapsPlace[];
  logUsage(places.length);
  return places.filter((x) => x && typeof x === "object" && x.name);
}

/**
 * Looks up the newest Google review for each place (1 review per place, so about $3 per 1,000 places after
 * Outscraper's 500 free reviews a month). Returns place_id -> date of the newest review, or null when it has none.
 */
export async function newestReviewDates(placeIds: string[], onProgress?: (msg: string) => void): Promise<Map<string, Date | null>> {
  const key = outscraperKey();
  const out = new Map<string, Date | null>();
  if (!key || !placeIds.length) return out;
  for (let i = 0; i < placeIds.length; i += 50) {
    const chunk = placeIds.slice(i, i + 50);
    const p = new URLSearchParams({ reviewsLimit: "1", sort: "newest", language: "en", async: "true", ignoreEmpty: "false" });
    for (const id of chunk) p.append("query", id);
    let body = await call(`${API}/maps/reviews-v3?${p}`, key);
    const started = Date.now();
    while (body.status && body.status.toLowerCase() === "pending") {
      if (Date.now() - started > 10 * 60_000) throw new Error("Outscraper reviews check took longer than 10 minutes.");
      onProgress?.("Checking newest reviews…");
      await sleep(4000);
      body = await call(body.results_location || `${API}/requests/${body.id}`, key);
    }
    const data = Array.isArray(body.data) ? body.data : [];
    const places = (data.every(Array.isArray) ? (data as unknown[][]).flat() : data) as {
      place_id?: string;
      google_id?: string;
      query?: string;
      reviews_data?: { review_timestamp?: number; review_datetime_utc?: string }[];
    }[];
    places.forEach((pl, n) => {
      const id = pl?.place_id || pl?.query || chunk[n];
      if (!id) return;
      const r = pl.reviews_data?.[0];
      let d: Date | null = null;
      if (r?.review_timestamp) d = new Date(r.review_timestamp * 1000);
      else if (r?.review_datetime_utc) {
        const t = Date.parse(r.review_datetime_utc.replace(/^(\d{2})\/(\d{2})\/(\d{4})/, "$3-$1-$2"));
        if (!Number.isNaN(t)) d = new Date(t);
      }
      out.set(id, d);
    });
  }
  return out;
}

/** Keeps a 30-day tally of businesses pulled, to show against Outscraper's 500 free a month. */
function logUsage(n: number) {
  const cutoff = Date.now() - 30 * 86_400_000;
  const log = (readConfig().outscraperUsage ?? []).filter((u) => u.at > cutoff);
  log.push({ at: Date.now(), count: n });
  writeConfig({ outscraperUsage: log });
}

export function usageLast30Days() {
  const cutoff = Date.now() - 30 * 86_400_000;
  return (readConfig().outscraperUsage ?? []).filter((u) => u.at > cutoff).reduce((s, u) => s + u.count, 0);
}

/** The newest Google reviews for one place, with whether the owner replied to each (about 20 reviews, a few cents after the free 500 a month). */
export async function recentReviews(placeId: string, limit = 20): Promise<{ at: Date | null; replied: boolean }[]> {
  const key = outscraperKey();
  if (!key) throw new Error("Add your Outscraper API key first.");
  const p = new URLSearchParams({ reviewsLimit: String(limit), sort: "newest", language: "en", async: "true", ignoreEmpty: "false" });
  p.append("query", placeId);
  let body = await call(`${API}/maps/reviews-v3?${p}`, key);
  const started = Date.now();
  while (body.status && body.status.toLowerCase() === "pending") {
    if (Date.now() - started > 5 * 60_000) throw new Error("Outscraper reviews check took longer than 5 minutes.");
    await sleep(3000);
    body = await call(body.results_location || `${API}/requests/${body.id}`, key);
  }
  const data = Array.isArray(body.data) ? body.data : [];
  const places = (data.every(Array.isArray) ? (data as unknown[][]).flat() : data) as {
    reviews_data?: { review_timestamp?: number; review_datetime_utc?: string; owner_answer?: string | null }[];
  }[];
  return (places[0]?.reviews_data ?? []).map((r) => {
    let at: Date | null = null;
    if (r.review_timestamp) at = new Date(r.review_timestamp * 1000);
    else if (r.review_datetime_utc) {
      const t = Date.parse(r.review_datetime_utc.replace(/^(\d{2})\/(\d{2})\/(\d{4})/, "$3-$1-$2"));
      if (!Number.isNaN(t)) at = new Date(t);
    }
    return { at, replied: Boolean(r.owner_answer && String(r.owner_answer).trim()) };
  });
}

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
};

type OutscraperResponse = { id?: string; status?: string; results_location?: string; data?: unknown; errorMessage?: string; error?: string };

const API = "https://api.app.outscraper.com";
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
    if (Date.now() - started > 8 * 60_000) throw new Error("Outscraper is taking longer than 8 minutes. Try fewer cities or a smaller limit.");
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

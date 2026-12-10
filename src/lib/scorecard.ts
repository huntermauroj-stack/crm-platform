import "server-only";
import { aiConfigured, anthropic } from "./ai";
import { outscraperKey, recentReviews, searchMaps, type MapsPlace } from "./outscraper";
import { checkSite } from "./site-check";
import type { CheckResult, Score, ScorecardResults } from "./scorecard-defs";

/** Everything here reads public pages and public search results, the same things any visitor sees. Nothing probes or attacks a site. */
export const SCORECARD_MODEL = process.env.SCORECARD_MODEL ?? "claude-sonnet-5-5";

export type ScorecardInput = { name: string; trade: string; town: string; website: string | null };

const unverified = (note: string, source = "not checked"): CheckResult => ({ score: null, note, source, auto: true });
const res = (score: Score, note: string, source: string): CheckResult => ({ score, note, source, auto: true });

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
async function fetchText(url: string, ms = 9000): Promise<{ ok: boolean; text: string; final: string; ms: number }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  const started = Date.now();
  try {
    const r = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": UA, Accept: "text/html,application/xml" }, cache: "no-store" });
    const text = r.ok ? (await r.text()).slice(0, 400_000) : "";
    return { ok: r.ok, text, final: r.url || url, ms: Date.now() - started };
  } catch {
    return { ok: false, text: "", final: url, ms: Date.now() - started };
  } finally {
    clearTimeout(t);
  }
}

async function pageSpeed(url: string): Promise<number | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 40_000);
    const r = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&url=${encodeURIComponent(url)}`, { signal: ctrl.signal, cache: "no-store" });
    clearTimeout(t);
    if (!r.ok) return null;
    const j = (await r.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } } } };
    const s = j.lighthouseResult?.categories?.performance?.score;
    return typeof s === "number" ? Math.round(s * 100) : null;
  } catch {
    return null;
  }
}

const SERVICE_WORDS = /(service|repair|install|replace|emergency|residential|commercial|drain|leak|heater|roof|plumb|electric|hvac|paint|fence|tree|wash|clean|remodel|concrete|gutter|siding|window|floor|deck|landscap|pest|handyman|mason|drywall)/i;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

async function websiteChecks(input: ScorecardInput, googleFound: boolean, out: Record<string, CheckResult>, notes: string[]) {
  if (!input.website) {
    const mk = (note: string, source: string) => (googleFound ? res(0, note, source) : unverified(note, source));
    const why = googleFound ? "No website listed on the Google profile" : "No website given and the Google profile couldn't be looked up";
    out.w1 = mk(why, "Google profile");
    out.w2 = mk(why, "Google profile");
    out.w3 = mk(why, "Google profile");
    return;
  }
  const site = await checkSite(input.website);
  const home = await fetchText(site.url ?? input.website);
  const html = home.text;
  const speed = site.status === "ok" || site.status === "outdated" || site.status === "no_https" ? await pageSpeed(site.url ?? input.website) : null;
  if (speed == null && home.ok) notes.push("Google PageSpeed didn't answer (it limits free use), so site speed uses the page load time instead.");

  // w1: secure, mobile-friendly, fast
  if (site.status === "broken" || site.status === "none") out.w1 = res(0, site.issue, "site fetch");
  else if (site.status === "unknown") out.w1 = unverified(site.issue, "site fetch");
  else {
    const speedNote = speed != null ? `PageSpeed mobile ${speed}/100` : `page loaded in ${(home.ms / 1000).toFixed(1)}s`;
    const good = site.status === "ok" && (speed != null ? speed >= 60 : home.ms < 3000);
    const poor = site.status === "free" || site.status === "social" || (speed != null && speed < 35);
    out.w1 = res(good ? 2 : poor ? 0 : 1, `${site.issue}; ${speedNote}`, speed != null ? "Google PageSpeed + site fetch" : "site fetch");
  }
  if (!home.ok || !html) {
    out.w2 ??= unverified("Couldn't read the site's pages", "site fetch");
    out.w3 ??= unverified("Couldn't read the site's pages", "site fetch");
    return;
  }
  // w2: service and town pages, from the sitemap when there is one, else the homepage's own links
  let origin = "";
  try {
    origin = new URL(home.final).origin;
  } catch {
    /* leave empty */
  }
  const paths = new Set<string>();
  const sm = origin ? await fetchText(`${origin}/sitemap.xml`, 6000) : null;
  if (sm?.ok && /<loc>/i.test(sm.text)) for (const m of sm.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) paths.add(m[1]);
  for (const m of html.matchAll(/href=["']([^"'#?]+)["']/gi)) {
    try {
      const u = new URL(m[1], home.final);
      if (u.origin === origin && u.pathname.length > 1) paths.add(u.origin + u.pathname);
    } catch {
      /* ignore bad links */
    }
  }
  const townSlug = slug(input.town);
  const serviceish = [...paths].filter((u) => {
    const p = new URL(u).pathname.toLowerCase();
    return p.length > 1 && !/\.(jpg|png|gif|svg|css|js|pdf)$/.test(p) && (SERVICE_WORDS.test(p) || (townSlug && p.includes(townSlug)));
  });
  out.w2 = res(serviceish.length >= 4 ? 2 : serviceish.length >= 1 ? 1 : 0, `${serviceish.length} service or town-style pages found (${paths.size} pages seen)`, sm?.ok ? "sitemap + homepage links" : "homepage links");
  // w3: call button, form, FAQ
  const tel = /href=["']tel:/i.test(html);
  const form = /<form[\s>]/i.test(html) || /contact/i.test(html);
  const faq = /faq|frequently asked/i.test(html);
  const schema = /"@type"\s*:\s*"?(LocalBusiness|Plumber|Electrician|RoofingContractor|HVACBusiness|HomeAndConstructionBusiness|GeneralContractor)/i.test(html);
  const n = [tel, form, faq].filter(Boolean).length;
  out.w3 = res(n === 3 ? 2 : n === 2 ? 1 : 0, `Tap-to-call ${tel ? "yes" : "no"}, contact form ${form ? "yes" : "no"}, FAQ ${faq ? "yes" : "no"}; business markup ${schema ? "yes" : "not found"}`, "homepage HTML");
}

const hasText = (v: unknown) => (typeof v === "string" ? v.trim().length > 0 : Boolean(v));

async function googleChecks(input: ScorecardInput, out: Record<string, CheckResult>, notes: string[]) {
  const ids = ["g1", "g2", "g3", "r1", "r2", "r3"];
  if (!outscraperKey()) {
    for (const id of ids) out[id] = unverified("Add your Outscraper key on the Lead Finder page to check Google profiles", "Outscraper");
    notes.push("No Outscraper key, so the Google profile and review checks were skipped.");
    return { place: null as MapsPlace | null, siteFromGoogle: null as string | null };
  }
  let place: MapsPlace | undefined;
  try {
    const found = await searchMaps([`${input.name}, ${input.town}`], 3);
    const want = input.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    place = found.find((p) => (p.name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").includes(want.slice(0, 8))) ?? found[0];
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    for (const id of ids) out[id] = unverified(msg, "Outscraper");
    notes.push(msg);
    return { place: null, siteFromGoogle: null };
  }
  if (!place) {
    for (const id of ids) out[id] = res(0, "No Google Business Profile found for this name and town", "Google Maps");
    return { place: null, siteFromGoogle: null };
  }
  const fields = [place.category || place.type, place.subtypes, place.working_hours, place.description, place.phone, place.site];
  const filled = fields.filter(hasText).length;
  out.g1 = res(filled >= 5 ? 2 : filled >= 3 ? 1 : 0, `${filled} of 6 fields filled (category, extra categories, hours, description, phone, website)${place.verified === false ? "; not verified" : ""}`, "Google Maps");
  const photos = place.photos_count ?? null;
  out.g2 = photos == null ? unverified("Photo count not available", "Google Maps") : res(photos >= 15 ? 2 : photos >= 5 ? 1 : 0, `${photos} photos on the profile (posts can't be seen in public data)`, "Google Maps");
  const subs = (place.subtypes ?? "").split(",").map((s) => s.trim()).filter(Boolean).length;
  out.g3 = res(subs >= 3 ? 2 : subs >= 1 ? 1 : 0, `${subs} categories listed; the service list itself can't be read from public data, so confirm it by eye`, "Google Maps");
  const rating = place.rating ?? 0;
  const count = place.reviews ?? 0;
  out.r1 = res(count >= 25 && rating >= 4.5 ? 2 : count >= 10 && rating >= 4 ? 1 : 0, `${count} reviews at ${rating || "no"} stars`, "Google Maps");
  if (place.place_id) {
    try {
      const rv = await recentReviews(place.place_id, 20);
      const newest = rv.map((r) => r.at).filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0];
      if (newest) {
        const days = Math.round((Date.now() - newest.getTime()) / 86_400_000);
        out.r2 = res(days <= 30 ? 2 : days <= 90 ? 1 : 0, `Newest review is ${days} days old`, "Outscraper reviews");
      } else out.r2 = res(0, "No reviews yet", "Outscraper reviews");
      const replied = rv.filter((r) => r.replied).length;
      out.r3 = rv.length ? res(replied / rv.length >= 0.5 ? 2 : replied > 0 ? 1 : 0, `Owner replied to ${replied} of the last ${rv.length} reviews`, "Outscraper reviews") : res(0, "No reviews to reply to", "Outscraper reviews");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      out.r2 = unverified(msg, "Outscraper reviews");
      out.r3 = unverified(msg, "Outscraper reviews");
      notes.push(msg);
    }
  } else {
    out.r2 = unverified("No place id from Google", "Outscraper");
    out.r3 = unverified("No place id from Google", "Outscraper");
  }
  return { place, siteFromGoogle: place.site ?? null };
}

type WebAnswer = {
  l1?: { score: Score; note: string };
  l2?: { score: Score; note: string };
  l3?: { score: Score; note: string };
  a1?: { score: Score; note: string };
  picks?: string[];
};

async function webSearchChecks(input: ScorecardInput, out: Record<string, CheckResult>, notes: string[]): Promise<string[]> {
  const ids = ["l1", "l2", "l3", "a1"] as const;
  if (!aiConfigured()) {
    for (const id of ids) out[id] = unverified("Add your Anthropic key in Settings to run these checks", "Claude web search");
    return [];
  }
  const prompt = `Business: ${input.name} (${input.trade}) in ${input.town}.${input.website ? ` Website: ${input.website}.` : " It has no website."}
Use web search to check, and report ONLY what the search results show. If you could not verify something, use null for its score and say so. Do not guess.
1. l1: Find its listings on Yelp, Facebook, Bing Places or Bing Maps, Apple Maps, BBB and Angi. Do the business name, address and phone match across the ones you find? Score 2 = found on 3+ sites with matching details, 1 = found on 1-2 sites or some details differ, 0 = found nowhere or details clearly conflict.
2. l2: Is the business visibly present on Bing and Apple Maps? Score 2 = on both, 1 = on one, 0 = neither found, null if you cannot tell.
3. l3: Is it listed in trade directories (Angi, Thumbtack, BBB, Nextdoor, HomeAdvisor, Yelp)? Score 2 = 3 or more, 1 = 1-2, 0 = none.
4. a1: Search "best ${input.trade} in ${input.town}". Is this business named among the top recommendations or listed results? Score 2 = named in the top 3, 1 = named lower, 0 = not named. In "picks", list up to 5 OTHER businesses that the search recommends.
Reply with ONLY a JSON object, no other text: {"l1":{"score":2,"note":"..."},"l2":{...},"l3":{...},"a1":{...},"picks":["..."]}. Notes are one short sentence that names the sites you checked.`;
  try {
    const r = await anthropic().beta.messages.create({
      model: SCORECARD_MODEL,
      max_tokens: 4000,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 8 }],
      messages: [{ role: "user", content: prompt }],
    } as never);
    const text = (r.content as { type: string; text?: string }[]).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error("The web search answer wasn't in the expected format.");
    const a = JSON.parse(json) as WebAnswer;
    const ok = (v: unknown): v is Score => v === 0 || v === 1 || v === 2 || v === null;
    for (const id of ids) {
      const x = a[id];
      out[id] = x && ok(x.score) ? res(x.score, String(x.note ?? ""), "Claude web search") : unverified("No answer", "Claude web search");
    }
    return (a.picks ?? []).filter((p) => typeof p === "string" && p.trim()).slice(0, 5);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    for (const id of ids) out[id] = unverified(`Web search check failed: ${msg.slice(0, 160)}`, "Claude web search");
    notes.push(`Web search checks failed: ${msg.slice(0, 200)}`);
    return [];
  }
}

async function mapsRankCheck(input: ScorecardInput, place: MapsPlace | null, out: Record<string, CheckResult>, notes: string[]): Promise<string[]> {
  if (!outscraperKey()) {
    out.a2 = unverified("Needs your Outscraper key", "Outscraper");
    return [];
  }
  try {
    const top = await searchMaps([`best ${input.trade} in ${input.town}`], 10);
    const idx = place?.place_id ? top.findIndex((p) => p.place_id === place.place_id) : top.findIndex((p) => (p.name ?? "").toLowerCase().includes(input.name.toLowerCase().slice(0, 8)));
    out.a2 = res(idx >= 0 && idx < 5 ? 2 : idx >= 5 ? 1 : 0, idx >= 0 ? `Ranks #${idx + 1} on Google Maps for "best ${input.trade} in ${input.town}"` : `Not in the top ${top.length} on Google Maps for "best ${input.trade} in ${input.town}"`, "Google Maps ranking");
    return top.filter((_, i) => i !== idx).slice(0, 5).map((p) => p.name ?? "").filter(Boolean);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    out.a2 = unverified(msg, "Outscraper");
    notes.push(msg);
    return [];
  }
}

export async function runScorecard(input: ScorecardInput): Promise<{ results: ScorecardResults; picks: string[]; website: string | null }> {
  const checks: Record<string, CheckResult> = {};
  const notes: string[] = [];
  // Google first: it may know the website when we weren't given one.
  const g = await googleChecks(input, checks, notes);
  const website = input.website || g.siteFromGoogle;
  const withSite = { ...input, website };
  const [, webPicks, mapPicks] = await Promise.all([websiteChecks(withSite, g.place != null, checks, notes), webSearchChecks(withSite, checks, notes), mapsRankCheck(withSite, g.place, checks, notes)]);
  checks.a3 = unverified("Needs a manual check: ask ChatGPT and Perplexity yourself and mark it here", "manual");
  checks.a3.auto = false;
  const own = input.name.toLowerCase().slice(0, 8);
  const picks = [...new Set([...webPicks, ...mapPicks])].filter((p) => !p.toLowerCase().includes(own)).slice(0, 6);
  return { results: { checks, ran: { at: Date.now(), notes } }, picks, website };
}

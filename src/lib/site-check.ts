import "server-only";

export type SiteStatus = "none" | "social" | "broken" | "free" | "no_https" | "outdated" | "ok" | "unknown";

export type SiteCheck = { status: SiteStatus; issue: string; url: string | null };

const SOCIAL = /(facebook\.com|fb\.com|instagram\.com|linkedin\.com|yelp\.com|nextdoor\.com|tiktok\.com|x\.com|twitter\.com|angi\.com|homeadvisor\.com|thumbtack\.com|houzz\.com|bbb\.org)/i;
const FREE = /(\.business\.site|\.wixsite\.com|\.godaddysites\.com|\.weebly\.com|\.square\.site|\.webflow\.io|\.carrd\.co|sites\.google\.com|\.jimdosite\.com|\.mystrikingly\.com|\.wordpress\.com|\.yolasite\.com)/i;
const PARKED = /(domain (is )?for sale|buy this domain|this domain (has expired|may be for sale)|parked free|godaddy\.com\/domains|sedoparking|hugedomains|dan\.com)/i;

function normalize(raw: string) {
  const s = raw.trim();
  return /^https?:\/\//i.test(s) ? s : `http://${s}`;
}

async function get(url: string, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", Accept: "text/html" },
      cache: "no-store",
    });
    const html = res.ok ? (await res.text()).slice(0, 300_000) : "";
    return { res, html };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Checks a business's listed website the way a customer would hit it: missing, social-only, dead, a free-builder page,
 * no HTTPS, or old (no mobile layout, copyright years out of date). A 403 is a bot block, not a broken site.
 */
export async function checkSite(raw: string | null | undefined): Promise<SiteCheck> {
  if (!raw || !raw.trim()) return { status: "none", issue: "No website listed on Google Business Profile", url: null };
  const url = normalize(raw);
  if (SOCIAL.test(url)) return { status: "social", issue: "Only a social media page is listed, no real website", url };
  let r: Awaited<ReturnType<typeof get>>;
  try {
    r = await get(url, 9000);
  } catch (e) {
    const msg = String((e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.message ?? e);
    if (/ENOTFOUND|EAI_AGAIN/i.test(msg)) return { status: "broken", issue: "Website domain doesn't resolve (dead or expired domain)", url };
    if (/CERT|SSL|TLS/i.test(msg)) return { status: "broken", issue: "Browser security warning: SSL certificate problem", url };
    if (/abort/i.test(msg)) return { status: "broken", issue: "Website times out and never loads", url };
    return { status: "broken", issue: "Website does not load (connection fails)", url };
  }
  const { res, html } = r;
  const final = res.url || url;
  if (res.status === 403 || res.status === 429) return { status: "unknown", issue: "Site blocks automated checks; look at it yourself", url };
  if (res.status === 404 || res.status === 410) return { status: "broken", issue: `Website returns a ${res.status} "page not found" error`, url };
  if (res.status >= 500) return { status: "broken", issue: `Website returns a server error (${res.status})`, url };
  if (!res.ok) return { status: "broken", issue: `Website returns an error (${res.status})`, url };
  if (PARKED.test(html)) return { status: "broken", issue: "Domain is parked or for sale, not a real site", url };
  if (FREE.test(final)) return { status: "free", issue: "Free website-builder page, not a custom site", url };
  if (SOCIAL.test(final)) return { status: "social", issue: "Website redirects to a social media page", url };
  if (final.startsWith("http://")) return { status: "no_https", issue: "No HTTPS, so browsers show it as \"Not secure\"", url };
  const year = new Date().getFullYear();
  const years = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map((m) => Number(m[1])).filter((y) => y > 1995 && y <= year);
  const newest = years.length ? Math.max(...years) : null;
  const mobile = /<meta[^>]+name=["']viewport["']/i.test(html);
  if (!mobile) return { status: "outdated", issue: "Website isn't mobile-friendly (no mobile layout)", url };
  if (newest && newest <= year - 4) return { status: "outdated", issue: `Website looks outdated (copyright ${newest})`, url };
  return { status: "ok", issue: "Website works", url };
}

/** Runs checks a few at a time so a 200-lead search finishes in about a minute. */
export async function checkSites<T>(items: T[], urlOf: (x: T) => string | null | undefined, concurrency = 8) {
  const out: SiteCheck[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (i < items.length) {
        const n = i++;
        out[n] = await checkSite(urlOf(items[n])).catch(() => ({ status: "unknown" as const, issue: "Couldn't check the site", url: null }));
      }
    }),
  );
  return out;
}

export const SITE_LABELS: Record<SiteStatus, string> = {
  none: "No website",
  social: "Social media only",
  broken: "Broken website",
  free: "Free/basic site only",
  no_https: "Outdated website",
  outdated: "Outdated website",
  ok: "Has a working website",
  unknown: "Website not checked",
};

export const SITE_TAGS: Record<SiteStatus, string> = {
  none: "no-website",
  social: "social-only",
  broken: "broken-website",
  free: "free-site-only",
  no_https: "outdated-website",
  outdated: "outdated-website",
  ok: "has-website",
  unknown: "site-unchecked",
};

import "server-only";
import tls from "node:tls";
import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { siteChecks, sites, type Site } from "@/db/schema";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) RapportUptime/1.0";

export function normalizeUrl(raw: string) {
  const s = raw.trim();
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function sslExpiry(host: string): Promise<Date | null> {
  return new Promise((resolve) => {
    const sock = tls.connect({ host, port: 443, servername: host, timeout: 10_000, rejectUnauthorized: false }, () => {
      const cert = sock.getPeerCertificate();
      sock.end();
      resolve(cert?.valid_to ? new Date(cert.valid_to) : null);
    });
    sock.on("error", () => resolve(null));
    sock.on("timeout", () => {
      sock.destroy();
      resolve(null);
    });
  });
}

/** Registrable domain, good enough for .com/.net/.org/.us style names. */
function apex(host: string) {
  const parts = host.replace(/^www\./, "").split(".");
  return parts.slice(-2).join(".");
}

async function domainExpiry(host: string): Promise<Date | null> {
  try {
    const res = await fetch(`https://rdap.org/domain/${apex(host)}`, { signal: AbortSignal.timeout(10_000), headers: { Accept: "application/rdap+json" } });
    if (!res.ok) return null;
    const j = (await res.json()) as { events?: { eventAction: string; eventDate: string }[] };
    const ev = j.events?.find((e) => e.eventAction === "expiration");
    return ev ? new Date(ev.eventDate) : null;
  } catch {
    return null;
  }
}

/** Loads the site like a visitor would, and checks its SSL certificate (and, once a day, its domain expiry). */
export async function checkOne(site: Site) {
  const url = normalizeUrl(site.url);
  const host = new URL(url).hostname;
  const t0 = Date.now();
  let ok = false;
  let code: number | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": UA }, cache: "no-store" });
    code = res.status;
    ok = res.status < 400 || res.status === 403; // 403 is usually a bot shield, not an outage
    if (!ok) error = `HTTP ${res.status}`;
    await res.body?.cancel();
  } catch (e) {
    error = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e);
  }
  const ms = Date.now() - t0;
  const now = new Date();
  const ssl = url.startsWith("https:") ? await sslExpiry(host) : null;
  const domainDue = !site.domainCheckedAt || now.getTime() - site.domainCheckedAt.getTime() > 86_400_000;
  const domain = domainDue ? await domainExpiry(host) : undefined;
  await db.insert(siteChecks).values({ siteId: site.id, ok, statusCode: code, responseMs: ok ? ms : null, checkedAt: now });
  await db
    .update(sites)
    .set({
      lastCheckedAt: now,
      up: ok,
      statusCode: code,
      responseMs: ok ? ms : null,
      lastError: error,
      downSince: ok ? null : (site.downSince ?? now),
      sslExpiresAt: ssl ?? site.sslExpiresAt,
      ...(domainDue ? { domainExpiresAt: domain ?? site.domainExpiresAt, domainCheckedAt: now } : {}),
    })
    .where(eq(sites.id, site.id));
  return ok;
}

export async function checkAllSites() {
  const all = await db.select().from(sites);
  let down = 0;
  for (const s of all) {
    try {
      if (!(await checkOne(s))) down++;
    } catch (e) {
      console.error("Site check failed", s.url, e);
    }
  }
  // Keep 90 days of history.
  await db.delete(siteChecks).where(lt(siteChecks.checkedAt, new Date(Date.now() - 90 * 86_400_000)));
  return { checked: all.length, down };
}

/** Uptime % per site over the last N days. */
export async function uptimeBySite(days = 30) {
  const since = Math.floor(Date.now() / 1000) - days * 86_400;
  const rows = await db
    .select({ id: siteChecks.siteId, total: sql<number>`count(*)`, up: sql<number>`sum(case when ${siteChecks.ok} then 1 else 0 end)` })
    .from(siteChecks)
    .where(and(sql`${siteChecks.checkedAt} >= ${since}`))
    .groupBy(siteChecks.siteId);
  return new Map(rows.map((r) => [r.id, r.total ? (r.up / r.total) * 100 : null]));
}

/** Checks every client site 2 minutes after start, then every 30 minutes while Rapport is open. */
export function startSiteMonitorTimer() {
  const g = globalThis as unknown as { __siteTimer?: NodeJS.Timeout };
  if (g.__siteTimer) return;
  setTimeout(() => void checkAllSites().catch(() => {}), 120_000);
  g.__siteTimer = setInterval(() => void checkAllSites().catch(() => {}), 30 * 60_000);
}

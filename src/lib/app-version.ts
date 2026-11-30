import "server-only";
import fs from "node:fs";
import path from "node:path";

/** The installed version (CI stamps package.json with 0.2.<build> before packaging). */
export function appVersion(): string {
  try {
    return JSON.parse(fs.readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "package.json"), "utf8")).version ?? "dev";
  } catch {
    return "dev";
  }
}

let cache: { at: number; version: string | null } | null = null;

/** Newest published release on GitHub, checked at most every 3 hours. Null if offline. */
export async function latestVersion(): Promise<string | null> {
  if (cache && Date.now() - cache.at < 3 * 3600_000) return cache.version;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch("https://api.github.com/repos/huntermauroj-stack/crm-platform/releases/latest", {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Rapport" },
      signal: ctrl.signal,
      cache: "no-store",
    });
    clearTimeout(t);
    const tag = res.ok ? ((await res.json()) as { tag_name?: string }).tag_name : null;
    cache = { at: Date.now(), version: tag ? tag.replace(/^v/, "") : null };
  } catch {
    cache = { at: Date.now(), version: null };
  }
  return cache.version;
}

export function isNewer(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}

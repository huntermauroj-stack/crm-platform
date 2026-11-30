import { sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts } from "@/db/schema";

/**
 * Call-first score, 0-100. Higher means call sooner:
 * the website problem you can fix (up to 40), how established they are by Google reviews (up to 35),
 * a strong rating (up to 15), and knowing the owner's name (10).
 */
export function leadScore(c: { firstName: string; notes: string | null; tags?: string | null }) {
  const notes = c.notes ?? "";
  const tags = (c.tags ?? "").toLowerCase();
  const type = (notes.match(/^Lead type:\s*([^(\n]+)/im)?.[1] ?? "").toLowerCase().trim();
  let s = 0;
  if (/no website/.test(type) || tags.includes("no-website")) s += 40;
  else if (/broken/.test(type) || tags.includes("broken-website")) s += 36;
  else if (/social/.test(type) || tags.includes("social-only")) s += 34;
  else if (/outdated|no https/.test(type) || tags.includes("outdated-website")) s += 28;
  else if (/free|basic/.test(type) || tags.includes("free-site-only")) s += 24;
  const g = notes.match(/Google:\s*([\d.]+)\s*stars?,\s*([\d,]+)\s*reviews?/i);
  if (g) {
    const rating = Number(g[1]);
    const reviews = Number(g[2].replace(/,/g, ""));
    s += Math.round(Math.min(1, Math.log10(1 + reviews) / Math.log10(201)) * 35);
    if (rating >= 4.7) s += 15;
    else if (rating >= 4.3) s += 10;
    else if (rating >= 4) s += 5;
  }
  if (c.firstName && !/^(owner|unknown|there)$/i.test(c.firstName.trim())) s += 10;
  return Math.max(0, Math.min(100, s));
}

/** Recomputes every contact's score. Cheap enough to run at startup and after imports. */
export async function rescoreAll() {
  const rows = await db.select({ id: contacts.id, firstName: contacts.firstName, notes: contacts.notes, tags: contacts.tags, leadScore: contacts.leadScore }).from(contacts);
  for (const r of rows) {
    const s = leadScore(r);
    if (s !== r.leadScore) await db.update(contacts).set({ leadScore: s }).where(sql`${contacts.id} = ${r.id}`);
  }
}

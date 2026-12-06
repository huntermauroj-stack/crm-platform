"use server";

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { companies, contacts, sites } from "@/db/schema";
import { checkAllSites, checkOne, normalizeUrl } from "./site-monitor";

function refresh() {
  revalidatePath("/", "layout");
}

export async function addSite(fd: FormData) {
  const raw = String(fd.get("url") ?? "").trim();
  if (!raw) return;
  const contactId = Number(fd.get("contactId")) || null;
  const c = contactId ? await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }) : null;
  const [s] = await db
    .insert(sites)
    .values({ url: normalizeUrl(raw), label: String(fd.get("label") ?? "").trim() || null, contactId: c?.id ?? null, companyId: c?.companyId ?? null })
    .returning();
  await checkOne(s).catch(() => {});
  refresh();
}

export async function removeSite(id: number) {
  await db.delete(sites).where(eq(sites.id, id));
  refresh();
}

export async function checkSiteNow(id: number) {
  const s = await db.query.sites.findFirst({ where: eq(sites.id, id) });
  if (s) await checkOne(s).catch(() => {});
  refresh();
}

export async function checkAllNow() {
  await checkAllSites();
  refresh();
}

/** Adds every client company that has a domain and isn't monitored yet. */
export async function addClientSites() {
  const have = new Set((await db.select({ u: sites.url }).from(sites)).map((r) => new URL(r.u).hostname.replace(/^www\./, "")));
  const rows = await db
    .selectDistinct({ coId: companies.id, name: companies.name, domain: companies.domain, contactId: contacts.id })
    .from(contacts)
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .where(and(inArray(contacts.status, ["client"]), isNotNull(companies.domain)));
  for (const r of rows) {
    if (!r.domain) continue;
    const url = normalizeUrl(r.domain);
    let host: string;
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (have.has(host)) continue;
    have.add(host);
    await db.insert(sites).values({ url, label: r.name, contactId: r.contactId, companyId: r.coId });
  }
  await checkAllSites();
  refresh();
}

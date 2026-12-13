"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { companies, contacts, CONTACT_STATUSES, lists, type ContactStatus } from "@/db/schema";
import { addContactsToList } from "./actions";
import type { ImportField, ImportRow } from "./import-fields";
import { phoneKey } from "./phone";
import { leadScore } from "./lead-score";

/** Creates (or reuses, by name) a list so an import can drop its contacts straight into it. */
export async function ensureList(name: string): Promise<number | null> {
  const n = name.trim();
  if (!n) return null;
  const existing = await db.query.lists.findFirst({ where: eq(lists.name, n) });
  if (existing) return existing.id;
  const [row] = await db.insert(lists).values({ name: n }).returning({ id: lists.id });
  return row?.id ?? null;
}

export type ImportResult = { created: number; updated: number; skipped: number; addedToList: number };

export async function importContacts(
  rows: ImportRow[],
  opts: { source?: string; listId?: number | null; defaultStatus?: ContactStatus; updateExisting?: boolean },
): Promise<ImportResult> {
  const companyCache = new Map<string, number>();
  const companyRows = await db
    .select({ id: companies.id, key: sql<string>`lower(${companies.name})` })
    .from(companies)
    .orderBy(companies.id);
  for (const c of companyRows) {
    if (!companyCache.has(c.key)) companyCache.set(c.key, c.id);
  }
  const byEmail = new Map<string, Set<number>>();
  const byLinkedin = new Map<string, Set<number>>();
  function indexKey(index: Map<string, Set<number>>, id: number, value: string | null, old?: string | null) {
    if (!value || value === old) return;
    if (old) index.get(old)?.delete(id);
    if (!index.has(value)) index.set(value, new Set());
    index.get(value)!.add(id);
  }

  const result: ImportResult = { created: 0, updated: 0, skipped: 0, addedToList: 0 };
  const ids: number[] = [];
  // Match existing contacts by phone too, since most trade leads have no email.
  const byPhone = new Map<string, number>();
  const keys = { email: contacts.email, linkedinUrl: contacts.linkedinUrl };
  for (const c of await db.select({ id: contacts.id, phone: contacts.phone, mobile: contacts.mobile, ...keys }).from(contacts)) {
    indexKey(byEmail, c.id, c.email);
    indexKey(byLinkedin, c.id, c.linkedinUrl);
    for (const p of [c.phone, c.mobile]) {
      const k = phoneKey(p);
      if (k && !byPhone.has(k)) byPhone.set(k, c.id);
    }
  }

  for (const raw of rows) {
    const r: ImportRow = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === "string" && v.trim()) r[k as ImportField] = v.trim();

    let first = r.firstName ?? null;
    let last = r.lastName ?? null;
    if (!first && r.fullName) {
      const parts = r.fullName.split(/\s+/);
      first = parts.shift() ?? null;
      last = parts.join(" ") || null;
    }
    if (!first && !r.email && !r.phone) {
      result.skipped++;
      continue;
    }

    let companyId: number | null = null;
    if (r.companyName) {
      const key = r.companyName.toLowerCase();
      companyId = companyCache.get(key) ?? null;
      if (!companyId) {
        const [c] = await db
          .insert(companies)
          .values({
            name: r.companyName,
            domain: r.companyDomain ?? null,
            industry: r.companyIndustry ?? null,
            size: r.companySize ?? null,
          })
          .returning({ id: companies.id });
        companyId = c.id;
        companyCache.set(key, companyId);
      }
    }

    const values = {
      firstName: first,
      lastName: last,
      title: r.title ?? null,
      email: r.email ?? null,
      phone: r.phone ?? null,
      mobile: r.mobile ?? null,
      linkedinUrl: r.linkedinUrl ?? null,
      location: r.location ?? null,
      tags: r.tags ?? null,
      notes: r.notes ?? null,
      companyId,
    };

    // The unindexed email OR LinkedIn lookup took the first row in id order.
    let existingId: number | undefined;
    for (const matches of [byEmail.get(values.email ?? ""), byLinkedin.get(values.linkedinUrl ?? "")]) {
      for (const id of matches ?? []) {
        if (existingId === undefined || id < existingId) existingId = id;
      }
    }
    if (existingId === undefined) {
      const hit = [values.phone, values.mobile].map(phoneKey).find((k) => k && byPhone.has(k));
      if (hit) existingId = byPhone.get(hit);
    }

    if (existingId !== undefined) {
      if (opts.updateExisting) {
        const patch = Object.fromEntries(Object.entries(values).filter(([, v]) => v != null));
        const match = eq(contacts.id, existingId);
        const [current] = await db
          .select({ firstName: contacts.firstName, notes: contacts.notes, tags: contacts.tags, ...keys })
          .from(contacts)
          .where(match);
        const score = leadScore({ ...current, ...patch });
        await db.update(contacts).set({ ...patch, leadScore: score, updatedAt: new Date() }).where(match);
        indexKey(byEmail, existingId, values.email, current.email);
        indexKey(byLinkedin, existingId, values.linkedinUrl, current.linkedinUrl);
        result.updated++;
      } else result.skipped++;
      ids.push(existingId);
      continue;
    }

    const statusRaw = r.status?.toLowerCase().replace(/\s+/g, "_") as ContactStatus | undefined;
    const status = statusRaw && CONTACT_STATUSES.includes(statusRaw) ? statusRaw : (opts.defaultStatus ?? "prospect");
    const contact = {
      ...values,
      firstName: first ?? r.email?.split("@")[0] ?? "Unknown",
      status,
      source: opts.source ?? "CSV import",
    };
    const [c] = await db.insert(contacts).values({ ...contact, leadScore: leadScore(contact) }).returning({ id: contacts.id });
    indexKey(byEmail, c.id, values.email);
    indexKey(byLinkedin, c.id, values.linkedinUrl);
    for (const p of [values.phone, values.mobile]) {
      const k = phoneKey(p);
      if (k && !byPhone.has(k)) byPhone.set(k, c.id);
    }
    ids.push(c.id);
    result.created++;
  }

  if (opts.listId && ids.length) result.addedToList = await addContactsToList(opts.listId, ids);
  revalidatePath("/", "layout");
  return result;
}

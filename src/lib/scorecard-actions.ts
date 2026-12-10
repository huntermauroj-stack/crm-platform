"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { companies, contacts, scorecards } from "@/db/schema";
import { runScorecard } from "./scorecard";
import { summarize, type CheckResult, type Score, type ScorecardResults } from "./scorecard-defs";

export type RunResult = { ok: true; id: number } | { ok: false; error: string };

/** Runs every automatic check (about a minute) and saves the scorecard. */
export async function createScorecard(input: { name: string; trade: string; town: string; website: string; contactId: number | null }): Promise<RunResult> {
  const name = input.name.trim();
  const trade = input.trade.trim();
  const town = input.town.trim();
  if (!name || !trade || !town) return { ok: false, error: "Business name, trade and town are all needed." };
  try {
    const { results, picks, website } = await runScorecard({ name, trade, town, website: input.website.trim() || null });
    const [row] = await db
      .insert(scorecards)
      .values({
        contactId: input.contactId,
        name,
        trade,
        town,
        website,
        picks: picks.join(", "),
        results: JSON.stringify(results),
        total: summarize(results.checks).total,
      })
      .returning({ id: scorecards.id });
    revalidatePath("/scorecards");
    return { ok: true, id: row.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Your own answer for one check (used for what can't be seen from outside, and to correct the automatic result). */
export async function setCheck(id: number, checkId: string, score: Score, note?: string) {
  const row = await db.query.scorecards.findFirst({ where: eq(scorecards.id, id) });
  if (!row) return;
  const results = JSON.parse(row.results) as ScorecardResults;
  const prev = results.checks[checkId];
  const next: CheckResult = score == null ? { score: null, note: prev?.note ?? "", source: prev?.source ?? "manual", auto: false } : { score, note: note ?? (prev?.auto ? `${prev.note} (changed by you)` : prev?.note ?? ""), source: "you", auto: false };
  results.checks[checkId] = next;
  await db.update(scorecards).set({ results: JSON.stringify(results), total: summarize(results.checks).total }).where(eq(scorecards.id, id));
  revalidatePath(`/scorecards/${id}`);
  revalidatePath("/scorecards");
}

export async function savePicks(id: number, picks: string) {
  await db.update(scorecards).set({ picks: picks.trim() }).where(eq(scorecards.id, id));
  revalidatePath(`/scorecards/${id}`);
}

export async function deleteScorecard(id: number) {
  await db.delete(scorecards).where(eq(scorecards.id, id));
  revalidatePath("/scorecards");
}

/** Pre-fills the form from a contact: business name, town and website. */
export async function contactPrefill(contactId: number) {
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  if (!c) return null;
  const co = c.companyId ? await db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }) : null;
  return { name: co?.name ?? "", trade: co?.industry ?? "", town: (co?.location ?? c.location ?? "").split(",")[0].trim(), website: co?.domain ?? "" };
}

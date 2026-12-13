"use server";

import { and, eq, inArray, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { contacts, listMembers, sequenceEnrollments, sequences } from "@/db/schema";
import { addDays } from "./format";
import { followUpIds } from "./email-stats";
import { parseSteps, STARTER_SEQUENCE } from "./sequence-defs";
import { runSequences } from "./sequences";

function refresh() {
  revalidatePath("/", "layout");
}

export async function saveSequence(id: number | null, input: { name: string; steps: unknown }): Promise<{ error?: string }> {
  const steps = parseSteps(input.steps);
  if (!input.name.trim()) return { error: "Give the sequence a name." };
  if (!steps.length) return { error: "Add at least one email." };
  const values = { name: input.name.trim(), steps: JSON.stringify(steps) };
  if (id) await db.update(sequences).set(values).where(eq(sequences.id, id));
  else await db.insert(sequences).values(values);
  refresh();
  return {};
}

export async function addStarterSequence() {
  await db.insert(sequences).values({ name: STARTER_SEQUENCE.name, steps: JSON.stringify(STARTER_SEQUENCE.steps) });
  refresh();
}

export async function toggleSequence(id: number) {
  const s = await db.query.sequences.findFirst({ where: eq(sequences.id, id) });
  if (!s) return;
  await db.update(sequences).set({ active: !s.active }).where(eq(sequences.id, id));
  refresh();
}

export async function deleteSequence(id: number) {
  await db.delete(sequences).where(eq(sequences.id, id));
  refresh();
}

/**
 * Enrolls contacts. Enrolling is your OK for the follow-ups to go out; each one stops as soon as the person
 * writes back, books, gets a call logged, becomes a client or is marked do not contact.
 */
export async function enroll(sequenceId: number, fd: FormData) {
  const seq = await db.query.sequences.findFirst({ where: eq(sequences.id, sequenceId) });
  if (!seq) return;
  const source = String(fd.get("source") ?? "");
  let ids: number[] = [];
  if (source === "no_reply") ids = await followUpIds(Number(fd.get("days")) || 3);
  else if (source.startsWith("list:")) {
    const listId = Number(source.slice(5));
    ids = (await db.select({ id: listMembers.contactId }).from(listMembers).where(eq(listMembers.listId, listId))).map((r) => r.id);
  }
  if (!ids.length) return;
  const ok = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      and(
        inArray(contacts.id, ids.slice(0, 500)),
        inArray(contacts.status, ["prospect", "lead", "opportunity"]),
        ne(contacts.email, ""),
      ),
    );
  const first = parseSteps(seq.steps)[0];
  const nextAt = addDays(new Date(), first?.days ?? 0);
  for (let i = 0; i < ok.length; i += 100) {
    const batch = ok.slice(i, i + 100).map(({ id }) => ({ sequenceId, contactId: id, nextAt }));
    await db.insert(sequenceEnrollments).values(batch).onConflictDoNothing();
  }
  refresh();
}

export async function stopEnrollment(id: number) {
  await db.update(sequenceEnrollments).set({ status: "stopped", endedAt: new Date() }).where(eq(sequenceEnrollments.id, id));
  refresh();
}

export async function runSequencesNow() {
  await runSequences(true);
  refresh();
}

import "server-only";
import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { db } from "@/db";
import { activities, contacts, problems, recordings } from "@/db/schema";
import { detect, type Signal, type SignalSource } from "./service-signals";

/** Reads call notes, transcripts, AI-found problems and contact notes, and returns every service signal in them. */
export async function loadSignals(contactId?: number): Promise<Signal[]> {
  const only = contactId != null;
  const [acts, recs, probs, people] = await Promise.all([
    db
      .select({ contactId: activities.contactId, body: activities.body, at: activities.occurredAt })
      .from(activities)
      .where(and(inArray(activities.type, ["call", "meeting", "note", "sms"]), isNotNull(activities.body), only ? eq(activities.contactId, contactId) : undefined))
      .orderBy(desc(activities.occurredAt))
      .limit(3000),
    db
      .select({ id: recordings.id, contactId: recordings.contactId, transcript: recordings.transcript, at: recordings.createdAt })
      .from(recordings)
      .where(and(isNotNull(recordings.transcript), only ? eq(recordings.contactId, contactId) : undefined))
      .orderBy(desc(recordings.createdAt))
      .limit(500),
    db
      .select({ contactId: problems.contactId, theme: problems.theme, title: problems.title, detail: problems.detail, at: problems.createdAt })
      .from(problems)
      .where(only ? eq(problems.contactId, contactId) : undefined)
      .limit(2000),
    db
      .select({ id: contacts.id, notes: contacts.notes, painPoints: contacts.painPoints, at: contacts.updatedAt })
      .from(contacts)
      .where(and(or(isNotNull(contacts.notes), isNotNull(contacts.painPoints)), only ? eq(contacts.id, contactId) : undefined))
      .limit(5000),
  ]);
  const sources: SignalSource[] = [
    ...acts.map((a) => ({ kind: "notes" as const, contactId: a.contactId, text: a.body, at: a.at })),
    ...recs.map((r) => ({ kind: "transcript" as const, contactId: r.contactId, text: r.transcript, at: r.at, href: `/recordings/${r.id}` })),
    ...probs.map((p) => ({ kind: "problem" as const, contactId: p.contactId, text: [p.theme, p.title, p.detail].filter(Boolean).join(". "), at: p.at })),
    ...people.map((c) => ({ kind: "contact" as const, contactId: c.id, text: [c.painPoints, c.notes].filter(Boolean).join("\n"), at: c.at })),
  ];
  return sources.flatMap(detect);
}

"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { contacts } from "@/db/schema";
import { leadScore } from "./lead-score";

/** Replaces the "Owner" placeholder with the real name and notes where it came from. */
export async function setOwnerName(input: { contactId: number; firstName: string; lastName?: string; source?: string }) {
  const firstName = input.firstName.trim();
  if (!firstName) throw new Error("Add at least a first name.");
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, input.contactId) });
  if (!c) throw new Error("Contact not found");
  const lastName = input.lastName?.trim() || null;
  const line = `Owner name: ${[firstName, lastName].filter(Boolean).join(" ")}${input.source ? ` (from ${input.source})` : ""}`;
  const notes = [c.notes, line].filter(Boolean).join("\n");
  const title = !c.title || /name not found/i.test(c.title) ? "Owner" : c.title;
  await db
    .update(contacts)
    .set({ firstName, lastName, title, notes, leadScore: leadScore({ firstName, notes, tags: c.tags }), updatedAt: new Date() })
    .where(eq(contacts.id, c.id));
  revalidatePath("/", "layout");
}

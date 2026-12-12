"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { activities, contacts, tasks } from "@/db/schema";
import { addTag } from "./text-defs";

export type TextOutcome = "sent" | "wrong_number" | "not_fit" | "replied_interested" | "replied_referral";

/** Logs one hand-sent text. Rapport never sends anything: Hunter copies the text and sends it from his own phone. */
export async function logText(contactId: number, outcome: TextOutcome, message: string) {
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  if (!c) return;
  let tags = c.tags;
  const patch: Partial<typeof contacts.$inferInsert> = {};
  if (outcome === "wrong_number") tags = addTag(addTag(tags, "texted"), "bad-number");
  else if (outcome === "not_fit") tags = addTag(addTag(tags, "texted"), "text-skip");
  else tags = addTag(tags, "texted");
  if (outcome === "replied_interested") tags = addTag(tags, "text-interested");
  if (outcome === "replied_referral") tags = addTag(tags, "text-referral");
  if (outcome === "sent" || outcome.startsWith("replied")) patch.lastContactedAt = new Date();
  if (outcome === "replied_interested") patch.status = "lead";
  patch.tags = tags;
  await db.update(contacts).set(patch).where(eq(contacts.id, contactId));
  if (outcome !== "wrong_number" && outcome !== "not_fit") {
    await db.insert(activities).values({
      type: "sms",
      contactId,
      companyId: c.companyId,
      subject: outcome === "sent" ? "Old-network text sent" : outcome === "replied_interested" ? "Replied: interested" : "Replied: knows someone",
      body: message,
    });
  }
  if (outcome === "replied_interested" || outcome === "replied_referral") {
    const due = new Date();
    due.setDate(due.getDate() + 1);
    await db.insert(tasks).values({
      title: outcome === "replied_interested" ? `Follow up: ${c.firstName} replied, interested` : `Follow up: ${c.firstName} may know someone`,
      type: "call",
      contactId,
      dueAt: due,
    });
  }
  revalidatePath("/texts");
  revalidatePath("/", "layout");
}

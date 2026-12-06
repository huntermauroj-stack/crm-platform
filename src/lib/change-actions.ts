"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { changeLog, CONTACT_STATUSES, contacts, DEAL_STAGES, deals, type ContactStatus, type DealStage } from "@/db/schema";
import { logChange } from "./change-log";

/** Puts a status or stage change back the way it was. */
export async function undoChange(id: number) {
  const c = await db.query.changeLog.findFirst({ where: eq(changeLog.id, id) });
  if (!c || c.undoneAt || !c.entityId || c.before == null) return;
  if (c.entity === "contact" && c.field === "status" && CONTACT_STATUSES.includes(c.before as ContactStatus)) {
    await db.update(contacts).set({ status: c.before as ContactStatus, updatedAt: new Date() }).where(eq(contacts.id, c.entityId));
  } else if (c.entity === "contact" && c.field === "tags") {
    await db.update(contacts).set({ tags: c.before || null, updatedAt: new Date() }).where(eq(contacts.id, c.entityId));
  } else if (c.entity === "deal" && c.field === "stage" && DEAL_STAGES.includes(c.before as DealStage)) {
    await db.update(deals).set({ stage: c.before as DealStage, updatedAt: new Date() }).where(eq(deals.id, c.entityId));
  } else return;
  await db.update(changeLog).set({ undoneAt: new Date() }).where(eq(changeLog.id, id));
  await logChange({ entity: c.entity, entityId: c.entityId, label: c.label, field: `undo ${c.field}`, before: c.after, after: c.before });
  revalidatePath("/", "layout");
}

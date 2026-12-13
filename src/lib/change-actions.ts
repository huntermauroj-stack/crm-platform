"use server";

import { and, eq, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { changeLog, CONTACT_STATUSES, contacts, DEAL_STAGES, deals, type ContactStatus, type DealStage } from "@/db/schema";
import { logChange } from "./change-log";

/** Restore a field only if it still has the value recorded by this change. */
export async function undoChange(id: number) {
  const c = await db.query.changeLog.findFirst({ where: eq(changeLog.id, id) });
  if (!c || c.undoneAt || !c.entityId || c.before == null || c.after == null) return;
  let result;
  if (c.entity === "contact" && c.field === "status" && CONTACT_STATUSES.includes(c.before as ContactStatus)) {
    result = await db.update(contacts).set({ status: c.before as ContactStatus, updatedAt: new Date() })
      .where(and(eq(contacts.id, c.entityId), eq(contacts.status, c.after as ContactStatus)));
  } else if (c.entity === "contact" && c.field === "tags") {
    const matches = c.after === "" ? or(isNull(contacts.tags), eq(contacts.tags, "")) : eq(contacts.tags, c.after);
    result = await db.update(contacts).set({ tags: c.before || null, updatedAt: new Date() })
      .where(and(eq(contacts.id, c.entityId), matches));
  } else if (c.entity === "deal" && c.field === "stage" && DEAL_STAGES.includes(c.before as DealStage)) {
    result = await db.update(deals).set({ stage: c.before as DealStage, updatedAt: new Date() })
      .where(and(eq(deals.id, c.entityId), eq(deals.stage, c.after as DealStage)));
  } else return;
  if (!result.rowsAffected) return;
  await db.update(changeLog).set({ undoneAt: new Date() }).where(eq(changeLog.id, id));
  await logChange({ entity: c.entity, entityId: c.entityId, label: c.label, field: `undo ${c.field}`, before: c.after, after: c.before });
  revalidatePath("/", "layout");
}

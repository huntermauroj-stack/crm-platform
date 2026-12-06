import "server-only";
import { db } from "@/db";
import { changeLog, type ChangeLogEntry } from "@/db/schema";

export type ChangeInput = {
  actor?: ChangeLogEntry["actor"];
  actorName?: string | null;
  entity: ChangeLogEntry["entity"];
  entityId: number | null;
  label?: string | null;
  field: string;
  before?: string | null;
  after?: string | null;
};

/** Records a change. Never throws: the log must not break the action it describes. */
export async function logChange(c: ChangeInput) {
  if (c.before != null && c.before === c.after) return;
  try {
    await db.insert(changeLog).values({
      actor: c.actor ?? "you",
      actorName: c.actorName ?? null,
      entity: c.entity,
      entityId: c.entityId,
      label: c.label ?? null,
      field: c.field,
      before: c.before ?? null,
      after: c.after ?? null,
    });
  } catch (e) {
    console.error("Change log failed", e);
  }
}

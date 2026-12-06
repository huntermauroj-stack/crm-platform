"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { contacts, timeEntries } from "@/db/schema";
import { parseDateInput } from "./format";

export async function addTime(fd: FormData) {
  const contactId = Number(fd.get("contactId")) || null;
  const hours = Number(fd.get("hours")) || 0;
  const mins = Number(fd.get("minutes")) || 0;
  const minutes = Math.round(hours * 60 + mins);
  if (!contactId || minutes <= 0) return;
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  await db.insert(timeEntries).values({
    contactId,
    companyId: c?.companyId ?? null,
    minutes,
    note: String(fd.get("note") ?? "").trim() || null,
    workedAt: parseDateInput(fd.get("workedAt")) ?? new Date(),
  });
  revalidatePath("/time");
}

export async function removeTime(id: number) {
  await db.delete(timeEntries).where(eq(timeEntries.id, id));
  revalidatePath("/time");
}

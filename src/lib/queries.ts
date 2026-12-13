import "server-only";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, contacts, tasks } from "@/db/schema";
import { endOfToday } from "./format";

export function contactTableQuery() {
  return db
    .select({
      id: contacts.id,
      firstName: contacts.firstName,
      lastName: contacts.lastName,
      title: contacts.title,
      email: contacts.email,
      phone: contacts.phone,
      mobile: contacts.mobile,
      status: contacts.status,
      tags: contacts.tags,
      leadScore: contacts.leadScore,
      lastContactedAt: contacts.lastContactedAt,
      nextFollowUpAt: contacts.nextFollowUpAt,
      companyId: contacts.companyId,
      companyName: companies.name,
    })
    .from(contacts)
    .leftJoin(companies, eq(contacts.companyId, companies.id));
}

export async function dueTaskCount() {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(tasks)
    .where(and(isNull(tasks.completedAt), lte(tasks.dueAt, endOfToday())));
  return r?.n ?? 0;
}

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? "Rapport OS";

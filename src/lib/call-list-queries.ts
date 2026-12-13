import "server-only";
import { and, eq, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { contacts, listMembers } from "@/db/schema";

// Left join for list summaries (keep membership and history), inner join for dialing.
export const callableContact = and(eq(contacts.id, listMembers.contactId), ne(contacts.status, "do_not_contact"));
export const remainingCalls = sql<number>`count(case when ${listMembers.done} = 0 then ${contacts.id} end)`;

export function nextListCall(listId: number) {
  return db
    .select({ m: listMembers, c: contacts })
    .from(listMembers)
    .innerJoin(contacts, callableContact)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.done, false)))
    .orderBy(listMembers.position)
    .limit(1);
}

export function listCallIds(listId: number, notSkipped?: SQL) {
  return db
    .select({ id: contacts.id })
    .from(listMembers)
    .innerJoin(contacts, callableContact)
    .where(and(eq(listMembers.listId, listId), eq(listMembers.done, false), notSkipped))
    .orderBy(listMembers.position);
}

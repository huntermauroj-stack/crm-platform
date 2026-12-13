"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { activities, contacts, tasks } from "@/db/schema";
import { DO_NOT_CONTACT_ERROR } from "./labels";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function loadContact(contactId: number) {
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) });
  if (!c) throw new Error("Contact not found");
  return c;
}

/** Saves a typed-in address on a contact that doesn't have one yet. */
async function rememberEmail(contactId: number, current: string | null, typed: string | null | undefined) {
  const email = typed?.trim();
  if (!current && email && EMAIL_RE.test(email)) {
    await db.update(contacts).set({ email, updatedAt: new Date() }).where(eq(contacts.id, contactId));
  }
}

/** Logs an email composed in Gmail on the contact's timeline. */
export async function logGmailEmail(input: { contactId: number; to?: string | null; subject: string; body: string }) {
  const c = await loadContact(input.contactId);
  const now = new Date();
  await db.insert(activities).values({
    type: "email",
    contactId: c.id,
    companyId: c.companyId,
    subject: input.subject.trim() || "Email",
    body: [input.to ? `To: ${input.to.trim()}` : null, input.body.trim() || null].filter(Boolean).join("\n\n") || null,
    occurredAt: now,
  });
  await db.update(contacts).set({ lastContactedAt: now, updatedAt: now }).where(eq(contacts.id, c.id));
  await rememberEmail(c.id, c.email, input.to);
  revalidatePath("/", "layout");
}

/** Logs a meeting created in Google Calendar and adds it to Tasks so it shows on the dashboard. */
export async function logCalendarMeeting(input: {
  contactId: number;
  title: string;
  startIso: string;
  durationMin: number;
  details?: string;
  guest?: string | null;
}) {
  const c = await loadContact(input.contactId);
  const start = new Date(input.startIso);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid meeting time");
  const title = input.title.trim() || "Meeting";
  const when = start.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  await db.insert(activities).values({
    type: "meeting",
    contactId: c.id,
    companyId: c.companyId,
    subject: `Meeting booked: ${title}`,
    body: [`${when} (${input.durationMin} min)`, input.details?.trim() || null].filter(Boolean).join("\n\n"),
  });
  await db.insert(tasks).values({
    title,
    type: "meeting",
    contactId: c.id,
    dueAt: start,
    notes: input.details?.trim() || null,
  });
  const now = new Date();
  await db.update(contacts).set({ nextFollowUpAt: start, lastContactedAt: now, updatedAt: now }).where(eq(contacts.id, c.id));
  await rememberEmail(c.id, c.email, input.guest);
  revalidatePath("/", "layout");
}

/** Sends through the connected Gmail account, then logs it like a composed email. */
export async function sendViaGmail(input: { contactId: number; to: string; subject: string; body: string }) {
  const to = input.to.trim();
  if (!EMAIL_RE.test(to)) throw new Error("Enter a valid email address.");
  if (!input.subject.trim()) throw new Error("Add a subject.");
  const c = await loadContact(input.contactId);
  if (c.status === "do_not_contact") return { error: DO_NOT_CONTACT_ERROR };
  const { sendGmail } = await import("./google");
  const sent = await sendGmail({ to, subject: input.subject, body: input.body });
  const now = new Date();
  await db.insert(activities).values({
    type: "email",
    contactId: c.id,
    companyId: c.companyId,
    subject: `Sent: ${input.subject.trim()}`,
    body: `To: ${to}\n\n${input.body.trim()}`,
    occurredAt: now,
    externalId: `gmail:${sent.id}:${c.id}`,
  }).onConflictDoNothing();
  await db.update(contacts).set({ lastContactedAt: now, updatedAt: now }).where(eq(contacts.id, c.id));
  await rememberEmail(c.id, c.email, to);
  revalidatePath("/", "layout");
}

/** Creates the event on your Google Calendar (inviting the guest, if any), then logs it. */
export async function createMeetingViaCalendar(input: {
  contactId: number;
  title: string;
  startIso: string;
  durationMin: number;
  details?: string;
  location?: string;
  guest?: string | null;
  timeZone?: string;
}) {
  const start = new Date(input.startIso);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid meeting time");
  const guest = input.guest?.trim();
  if (guest && !EMAIL_RE.test(guest)) throw new Error("The invite email doesn't look right.");
  const c = await loadContact(input.contactId);
  if (guest && c.status === "do_not_contact") return { error: DO_NOT_CONTACT_ERROR };
  const { createCalendarEvent } = await import("./google");
  const ev = await createCalendarEvent({
    title: input.title.trim() || "Meeting",
    start,
    durationMin: input.durationMin,
    details: input.details,
    location: input.location,
    guests: guest ? [guest] : [],
    timeZone: input.timeZone,
  });
  const ext = `gcal:${ev.id}:${c.id}`;
  const title = input.title.trim() || "Meeting";
  const when = start.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: input.timeZone });
  await db.insert(activities).values({
    type: "meeting",
    contactId: c.id,
    companyId: c.companyId,
    subject: `Meeting booked: ${title}`,
    body: [`${when} (${input.durationMin} min)${guest ? `, invite sent to ${guest}` : ""}`, input.details?.trim() || null].filter(Boolean).join("\n\n"),
    externalId: ext,
  }).onConflictDoNothing();
  await db.insert(tasks).values({ title, type: "meeting", contactId: c.id, dueAt: start, notes: ev.htmlLink, externalId: ext }).onConflictDoNothing();
  const now = new Date();
  await db.update(contacts).set({ nextFollowUpAt: start, lastContactedAt: now, updatedAt: now }).where(eq(contacts.id, c.id));
  await rememberEmail(c.id, c.email, guest);
  revalidatePath("/", "layout");
  return { link: ev.htmlLink };
}

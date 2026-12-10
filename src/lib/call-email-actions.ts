"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { activities, companies, contacts, CALL_OUTCOMES, type CallOutcome } from "@/db/schema";
import { aiConfigured, anthropic } from "./ai";
import { BOOKING_LINK } from "./call-email-defs";
import { mergeVars } from "./google-links";
import { OUTCOME_LABELS } from "./labels";

/** Email drafts are short, simple writing, so they use the lightest model. */
const EMAIL_DRAFT_MODEL = process.env.EMAIL_DRAFT_MODEL ?? "claude-haiku-5-5";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sends the email Hunter wrote or approved in the call workspace, from his Gmail, and logs it on the contact. */
export async function sendCallEmail(input: { contactId: number; to: string; subject: string; body: string }): Promise<{ error?: string }> {
  const to = input.to.trim();
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!EMAIL_RE.test(to)) return { error: "Add a valid email address first." };
  if (!subject || !body) return { error: "Add a subject and a message." };
  const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, input.contactId) });
  if (!contact) return { error: "Contact not found." };
  if (contact.status === "do_not_contact") return { error: "This contact is marked do not contact." };
  const { googleReady } = await import("./google-sync");
  if (!googleReady()) return { error: "Connect Google in Settings to send from Gmail." };
  const { dailyLimit, sentToday } = await import("./email-templates");
  if ((await sentToday()) >= dailyLimit()) return { error: "You've hit today's email limit (change it on the Emails page)." };
  try {
    const { sendGmail } = await import("./google");
    const sent = await sendGmail({ to, subject, body });
    const now = new Date();
    await db
      .insert(activities)
      .values({
        type: "email",
        contactId: contact.id,
        companyId: contact.companyId,
        subject: `Sent (Call follow-up): ${subject}`,
        body: `To: ${to}\n\n${body}`,
        occurredAt: now,
        externalId: `gmail:${sent.id}:${contact.id}`,
      })
      .onConflictDoNothing();
    await db
      .update(contacts)
      .set({ lastContactedAt: now, updatedAt: now, ...(contact.email ? {} : { email: to }) })
      .where(eq(contacts.id, contact.id));
    revalidatePath("/", "layout");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Claude rewrites the draft around what was said on the call. Nothing is sent. */
export async function aiCallDraft(input: {
  contactId: number;
  outcome: CallOutcome | null;
  notes: string;
  subject: string;
  body: string;
}): Promise<{ subject?: string; body?: string; error?: string }> {
  if (!aiConfigured()) return { error: "Add your Anthropic key in Settings to use AI drafts." };
  if (input.outcome && !CALL_OUTCOMES.includes(input.outcome)) return { error: "Unknown outcome." };
  const c = await db.query.contacts.findFirst({ where: eq(contacts.id, input.contactId) });
  if (!c) return { error: "Contact not found." };
  const company = c.companyId ? await db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }) : null;
  const v = mergeVars(c, company?.name ?? null);
  const facts = [
    `Owner first name: ${v.first}`,
    `Business: ${v.company}${company?.industry ? ` (${company.industry})` : ""}`,
    v.preview && `Free preview site Hunter built for them: ${v.preview}`,
    v.issue && `Problem with their current website: ${v.issue}`,
    `Booking link: ${BOOKING_LINK}`,
    `Call outcome: ${input.outcome ? OUTCOME_LABELS[input.outcome] : "not called yet"}`,
    input.notes.trim() && `Hunter's call notes: ${input.notes.trim()}`,
    c.painPoints && `Known pain points: ${c.painPoints}`,
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const res = await anthropic().messages.create({
      model: EMAIL_DRAFT_MODEL,
      max_tokens: 800,
      system:
        "You write short follow-up emails for Hunter Mauro, who runs Mauro Web & AI, a small local web design business in Charlotte, NC, after he calls a trades business owner. " +
        "Style: casual, warm, plain words, under 90 words, no pricing, no hype, no exclamation-point spam. Only include the preview link if the owner talked with Hunter (connected, call back, or meeting booked). " +
        "Use what the call notes say. Never invent facts that aren't given. Keep Hunter's sign-off block exactly as in the current draft. " +
        'Reply with only JSON: {"subject": "...", "body": "..."}',
      messages: [
        {
          role: "user",
          content: `<facts>\n${facts}\n</facts>\n\n<current_draft>\nSubject: ${input.subject}\n\n${input.body}\n</current_draft>`,
        },
      ],
    });
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    const json = text.match(/\{[\s\S]*\}/)?.[0];
    if (!json) return { error: "Couldn't read Claude's draft. Try again." };
    const out = JSON.parse(json) as { subject?: unknown; body?: unknown };
    if (typeof out.body !== "string" || !out.body.trim()) return { error: "Claude returned an empty draft." };
    return { subject: typeof out.subject === "string" ? out.subject : input.subject, body: out.body };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

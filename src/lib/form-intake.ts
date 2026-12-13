import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, tasks } from "@/db/schema";
import { fireAutomations } from "./automations";
import { logChange } from "./change-log";
import { gfetch, googleItems } from "./google";
import { phoneKey } from "./phone";

export type FormLead = { name?: string; business?: string; phone?: string; email?: string; trade?: string; website?: string; message?: string; page?: string };

const decode = (s: string) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

/** Reads the Name/Value table in a FormSubmit notification email. */
export function parseFormSubmitHtml(html: string): FormLead {
  const fields: Record<string, string> = {};
  for (const m of html.matchAll(/<strong>([^<]+)<\/strong>[\s\S]*?<pre[^>]*>([\s\S]*?)<\/pre>/gi)) fields[decode(m[1]).toLowerCase()] = decode(m[2]);
  const pick = (...keys: string[]) => keys.map((k) => fields[k]).find((v) => v && v.toLowerCase() !== "none");
  return {
    name: pick("name", "your name", "full name"),
    business: pick("business", "business name", "company"),
    phone: pick("phone", "phone number"),
    email: pick("email", "e-mail", "email address"),
    trade: pick("trade", "industry", "service"),
    website: pick("current website", "website"),
    message: pick("message", "notes", "comments"),
    page: html.match(/submitted your form on (https?:\/\/[^\s<]+)/i)?.[1]?.replace(/\.$/, ""),
  };
}

/**
 * Turns a website form submission into a lead: a new contact (or a note on the existing one if the email or phone
 * matches), plus a "call back" task due today. Returns the contact id, or null if it was a duplicate.
 */
export async function ingestFormLead(lead: FormLead, externalId: string, at = new Date()) {
  const email = lead.email?.toLowerCase().trim() || null;
  const pk = phoneKey(lead.phone);
  const details = [
    lead.trade && `Trade: ${lead.trade}`,
    lead.website && `Current website: ${lead.website}`,
    lead.message && `Message: ${lead.message}`,
    lead.page && `Form: ${lead.page}`,
  ]
    .filter(Boolean)
    .join("\n");
  const result = await db.transaction(async (tx) => {
    const dupe = await tx.query.activities.findFirst({ where: eq(activities.externalId, externalId) });
    if (dupe) return null;
    let contact = email
      ? await tx.query.contacts.findFirst({ columns: { id: true, companyId: true }, where: sql`lower(${contacts.email}) = ${email}` })
      : undefined;
    if (!contact && pk) {
      const all = await tx
        .select({ id: contacts.id, companyId: contacts.companyId, phone: contacts.phone, mobile: contacts.mobile })
        .from(contacts)
        .where(sql`${contacts.phone} is not null or ${contacts.mobile} is not null`);
      contact = all.find((c) => phoneKey(c.phone) === pk || phoneKey(c.mobile) === pk);
    }
    const created = !contact;
    if (!contact) {
      let companyId: number | null = null;
      if (lead.business) {
        const co = await tx.query.companies.findFirst({ where: sql`lower(${companies.name}) = ${lead.business.toLowerCase()}` });
        companyId = co?.id ?? (await tx.insert(companies).values({ name: lead.business, industry: lead.trade ?? null, domain: lead.website ?? null }).returning({ id: companies.id }))[0].id;
      }
      const [first, ...rest] = (lead.name || lead.business || "Website lead").split(/\s+/);
      [contact] = await tx
        .insert(contacts)
        .values({ firstName: first, lastName: rest.join(" ") || null, email, phone: lead.phone ?? null, companyId, status: "lead", source: "Website form", tags: "website-form", notes: details || null })
        .returning({ id: contacts.id, companyId: contacts.companyId });
    }
    await tx.insert(activities).values({
      type: "note",
      contactId: contact.id,
      companyId: contact.companyId,
      subject: "Website form: free preview request",
      body: details || null,
      occurredAt: at,
      externalId,
    });
    const due = new Date();
    due.setHours(due.getHours() + 1, 0, 0, 0);
    await tx.insert(tasks).values({ title: `Call back website lead: ${lead.business ?? lead.name ?? "new lead"}`, type: "call", contactId: contact.id, dueAt: due, notes: details || null });
    await tx.update(contacts).set({ nextFollowUpAt: due }).where(eq(contacts.id, contact.id));
    return { contactId: contact.id, created };
  });
  if (!result) return null;
  const { contactId, created } = result;
  await logChange({ actor: "form", actorName: "Website form", entity: "contact", entityId: contactId, label: lead.business ?? lead.name ?? null, field: created ? "created" : "form submitted again" });
  if (created) await fireAutomations({ trigger: "contact_created", contactId });
  return contactId;
}

type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };

function htmlOf(p: Part | undefined): string | null {
  if (!p) return null;
  if (p.mimeType === "text/html" && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
  for (const c of p.parts ?? []) {
    const h = htmlOf(c);
    if (h) return h;
  }
  return null;
}

/** Pulls FormSubmit notification emails from Gmail into Rapport as leads. Test submissions are skipped. */
export async function syncFormSubmissions(sinceDays: number, cursor: { pageToken?: string; added: number } = { added: 0 }) {
  const q = `from:submissions@formsubmit.co -subject:(activate OR confirm) newer_than:${sinceDays}d`;
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages?${new URLSearchParams({ q, maxResults: "50" })}`;
  for await (const { id } of googleItems<{ id: string }>(url, "messages", cursor)) {
    const ext = `form:${id}`;
    if (await db.query.activities.findFirst({ where: eq(activities.externalId, ext) })) continue;
    const m = await gfetch<{ internalDate?: string; payload?: Part & { headers?: { name: string; value: string }[] } }>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`,
    );
    const subject = m.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value ?? "";
    const html = htmlOf(m.payload);
    if (!html) continue;
    const lead = parseFormSubmitHtml(html);
    if (/system test|\bTEST\b/.test(subject) || /^TEST\b/.test(lead.business ?? "") || /ignore/i.test(lead.message ?? "")) continue;
    if (!lead.email && !lead.phone) continue;
    if (await ingestFormLead(lead, ext, new Date(Number(m.internalDate ?? Date.now())))) cursor.added++;
  }
  return cursor.added;
}

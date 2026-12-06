"use server";

import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { activities, companies, contacts, contracts, deals, PLANS, subscriptions, type Plan } from "@/db/schema";
import { logActivity } from "./agent-feed";
import { PLAN_INFO } from "./billing-defs";
import { logChange } from "./change-log";
import { readConfig, writeConfig } from "./config";
import { CONTRACT_FIELDS, fieldLabel, missingFields, parseFields, PLAN_CONTRACT_TEXT, type ContractFields } from "./contract-defs";
import { DEFAULT_CONTRACT_TEXT } from "./contract-template-text";
import { fullName } from "./format";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function refresh() {
  revalidatePath("/", "layout");
}

function today() {
  return new Date().toLocaleDateString("en-US", { dateStyle: "long" });
}

/** Guesses the plan from the contact's latest deal (service name or monthly price). */
function planFromDeal(d: { service: string | null; name: string; value: number | null; billing: string | null } | undefined): Plan {
  if (!d) return "care";
  const s = `${d.service ?? ""} ${d.name}`.toLowerCase();
  if (s.includes("care plus") || s.includes("care+")) return "care_plus";
  if (s.includes("own it") || d.value === 1800) return "own_it";
  if (s.includes("visibility")) return "ai_visibility";
  if (d.value === 250) return "care_plus";
  return "care";
}

/** Starts a contract, filled in from the contact, their company and their latest deal. */
export async function createContract(contactId: number | null) {
  const contact = contactId ? await db.query.contacts.findFirst({ where: eq(contacts.id, contactId) }) : null;
  const company = contact?.companyId ? await db.query.companies.findFirst({ where: eq(companies.id, contact.companyId) }) : null;
  const deal = contact ? (await db.select().from(deals).where(eq(deals.contactId, contact.id)).orderBy(desc(deals.createdAt)).limit(1))[0] : undefined;
  const plan = planFromDeal(deal);
  const provider = readConfig().contractProvider ?? {};
  const fields: ContractFields = {
    effectiveDate: today(),
    setupFee: "$0",
    pages: "5",
    plan: PLAN_CONTRACT_TEXT[plan],
    clientBusiness: company?.name ?? "",
    clientName: contact ? fullName(contact) : "",
    clientTitle: contact?.title || "Owner",
    clientEmail: contact?.email ?? "",
    clientPhone: contact?.mobile || contact?.phone || company?.phone || "",
    clientAddress: company?.location || contact?.location || "",
    industry: company?.industry ?? "",
    domain: company?.domain ?? "",
    ...provider,
  };
  const label = company?.name || (contact ? fullName(contact) : "New client");
  const [row] = await db
    .insert(contracts)
    .values({
      contactId: contact?.id ?? null,
      companyId: company?.id ?? null,
      dealId: deal?.id ?? null,
      title: `Service agreement: ${label}`,
      plan,
      fields: JSON.stringify(fields),
      body: DEFAULT_CONTRACT_TEXT,
    })
    .returning({ id: contracts.id });
  await logChange({ entity: "contract", entityId: row.id, label, field: "created", after: PLAN_INFO[plan].label });
  refresh();
  redirect(`/contracts/${row.id}`);
}

export async function saveContract(id: number, input: { title: string; plan: string; fields: ContractFields; body: string }) {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) throw new Error("Contract not found");
  if (c.status === "signed") throw new Error("This contract is signed. Make a copy to change it.");
  const plan = (PLANS.includes(input.plan as Plan) ? input.plan : c.plan) as Plan;
  const allowed = new Set<string>(CONTRACT_FIELDS.map((f) => f.key));
  const fields: ContractFields = {};
  for (const [k, v] of Object.entries(input.fields ?? {})) if (allowed.has(k) && typeof v === "string") fields[k as keyof ContractFields] = v.slice(0, 500);
  const body = input.body?.trim() ? input.body : DEFAULT_CONTRACT_TEXT;
  await db
    .update(contracts)
    .set({ title: input.title.trim() || c.title, plan, fields: JSON.stringify(fields), body, updatedAt: new Date() })
    .where(eq(contracts.id, id));
  const provider = { providerName: fields.providerName, providerAddress: fields.providerAddress, providerSigner: fields.providerSigner };
  if (Object.values(provider).some((v) => v?.trim())) writeConfig({ contractProvider: { ...readConfig().contractProvider, ...Object.fromEntries(Object.entries(provider).filter(([, v]) => v?.trim())) } });
  refresh();
}

export async function resetContractText(id: number) {
  await db.update(contracts).set({ body: DEFAULT_CONTRACT_TEXT, updatedAt: new Date() }).where(eq(contracts.id, id));
  refresh();
}

/** Emails the contract PDF from your Gmail and marks it sent. */
export async function sendContract(id: number, input: { to: string; subject: string; message: string }) {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) throw new Error("Contract not found");
  const to = input.to.trim();
  if (!EMAIL_RE.test(to)) throw new Error("Enter a valid email address.");
  const missing = missingFields(c.body, parseFields(c.fields));
  if (missing.length) throw new Error(`Fill in first: ${missing.map(fieldLabel).join(", ")}.`);
  const now = new Date();
  const sentCopy = { ...c, status: "sent" as const, sentAt: now, sentTo: to };
  const { contractPdf, contractFileName } = await import("./contract-pdf");
  const { sendGmailWithAttachment } = await import("./google");
  const pdf = await contractPdf(sentCopy);
  const sent = await sendGmailWithAttachment({
    to,
    subject: input.subject.trim() || c.title,
    body: input.message,
    file: { name: contractFileName(c), type: "application/pdf", data: pdf },
  });
  await db.update(contracts).set({ status: "sent", sentAt: now, sentTo: to, gmailThreadId: sent.threadId, updatedAt: now }).where(eq(contracts.id, id));
  if (c.contactId) {
    const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, c.contactId) });
    await db
      .insert(activities)
      .values({
        type: "email",
        contactId: c.contactId,
        companyId: c.companyId,
        subject: `Contract sent: ${c.title}`,
        body: `To: ${to}\nAttached: ${contractFileName(c)}\n\n${input.message.trim()}`,
        occurredAt: now,
        externalId: `gmail:${sent.id}:${c.contactId}`,
      })
      .onConflictDoNothing();
    if (contact && !contact.email) await db.update(contacts).set({ email: to }).where(eq(contacts.id, contact.id));
    await db.update(contacts).set({ lastContactedAt: now, updatedAt: now }).where(eq(contacts.id, c.contactId));
  }
  await logChange({ entity: "contract", entityId: id, label: c.title, field: "status", before: c.status, after: "sent" });
  await logActivity({ department: "Sales Support", job: "Contracts", text: `Contract sent to ${to}`, result: c.title, link: `/contracts/${id}` });
  refresh();
}

/** Records the client's signature. Optionally makes them a client and starts their billing. */
export async function markContractSigned(id: number, fd: FormData) {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) return;
  const f = parseFields(c.fields);
  const signedName = String(fd.get("signedName") ?? "").trim() || f.clientName || "Client";
  const dateStr = String(fd.get("signedAt") ?? "");
  const signedAt = dateStr ? new Date(`${dateStr}T12:00:00`) : new Date();
  await db.update(contracts).set({ status: "signed", signedName, signedAt, updatedAt: new Date() }).where(eq(contracts.id, id));
  await logChange({ entity: "contract", entityId: id, label: c.title, field: "status", before: c.status, after: "signed" });
  await logActivity({ department: "Sales Support", job: "Contracts", text: `Contract signed by ${signedName}`, result: c.title, link: `/contracts/${id}` });

  if (c.contactId) {
    await db.insert(activities).values({ type: "note", contactId: c.contactId, companyId: c.companyId, subject: `Contract signed: ${c.title}`, body: `Signed by ${signedName} on ${signedAt.toLocaleDateString()}.` });
    if (fd.get("makeClient")) {
      const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, c.contactId) });
      if (contact && contact.status !== "client") {
        await db.update(contacts).set({ status: "client", updatedAt: new Date() }).where(eq(contacts.id, contact.id));
        await logChange({ entity: "contact", entityId: contact.id, label: fullName(contact), field: "status", before: contact.status, after: "client" });
      }
      if (c.dealId) await db.update(deals).set({ stage: "won", updatedAt: new Date() }).where(eq(deals.id, c.dealId));
    }
  }
  if (fd.get("addBilling")) {
    const existing = c.contactId ? await db.query.subscriptions.findFirst({ where: eq(subscriptions.contactId, c.contactId) }) : null;
    if (!existing) {
      const info = PLAN_INFO[c.plan];
      const [s] = await db
        .insert(subscriptions)
        .values({
          name: f.clientBusiness || c.title,
          plan: c.plan,
          amount: info.amount,
          interval: info.interval,
          status: "active",
          contactId: c.contactId,
          companyId: c.companyId,
          dealId: c.dealId,
          startedAt: signedAt,
          nextDueAt: signedAt,
          notes: `From contract signed ${signedAt.toLocaleDateString()}.${c.plan === "own_it" ? " $900 due at signing, $900 before handoff." : ""}`,
        })
        .returning({ id: subscriptions.id });
      await logChange({ entity: "invoice", entityId: s.id, label: f.clientBusiness || c.title, field: "created", after: `${info.label} from contract` });
    }
  }
  refresh();
}

export async function setContractStatus(id: number, status: "draft" | "void") {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) return;
  await db.update(contracts).set({ status, ...(status === "draft" ? { signedAt: null, signedName: null } : {}), updatedAt: new Date() }).where(eq(contracts.id, id));
  await logChange({ entity: "contract", entityId: id, label: c.title, field: "status", before: c.status, after: status });
  refresh();
}

export async function duplicateContract(id: number) {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) return;
  const f = { ...parseFields(c.fields), effectiveDate: today() };
  const [row] = await db
    .insert(contracts)
    .values({ contactId: c.contactId, companyId: c.companyId, dealId: c.dealId, title: `${c.title} (copy)`, plan: c.plan, fields: JSON.stringify(f), body: c.body })
    .returning({ id: contracts.id });
  refresh();
  redirect(`/contracts/${row.id}`);
}

export async function deleteContract(id: number) {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) return;
  await db.delete(contracts).where(eq(contracts.id, id));
  await logChange({ entity: "contract", entityId: id, label: c.title, field: "deleted" });
  refresh();
  redirect("/contracts");
}

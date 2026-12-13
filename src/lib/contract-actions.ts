"use server";

import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { activities, companies, contacts, contracts, deals, PLANS, type Plan } from "@/db/schema";
import { logActivity } from "./agent-feed";
import { PLAN_INFO } from "./billing-defs";
import { logChange } from "./change-log";
import { readConfig, writeConfig } from "./config";
import { CONTRACT_FIELDS, fieldLabel, missingFields, parseFields, PLAN_CONTRACT_TEXT, type ContractFields } from "./contract-defs";
import { DEFAULT_CONTRACT_TEXT } from "./contract-template-text";
import { finalizeSigned } from "./contract-sign";
import { fullName } from "./format";
import { DO_NOT_CONTACT_ERROR } from "./labels";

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
  const contact = c.contactId ? await db.query.contacts.findFirst({ where: eq(contacts.id, c.contactId) }) : null;
  if (contact?.status === "do_not_contact") return { error: DO_NOT_CONTACT_ERROR };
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
  await db.update(contracts).set({ status: "sent", signMethod: "gmail", sentAt: now, sentTo: to, gmailThreadId: sent.threadId, updatedAt: now }).where(eq(contracts.id, id));
  if (c.contactId) {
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
  const dateStr = String(fd.get("signedAt") ?? "");
  await finalizeSigned(c, {
    signedName: String(fd.get("signedName") ?? "").trim(),
    signedAt: dateStr ? new Date(`${dateStr}T12:00:00`) : new Date(),
    makeClient: Boolean(fd.get("makeClient")),
    addBilling: Boolean(fd.get("addBilling")),
  });
  refresh();
}

/** Uploads the contract PDF to Drive ("Rapport Contracts") and returns the link to open it for Google eSignature. */
export async function startGoogleESign(id: number): Promise<{ url: string }> {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) throw new Error("Contract not found");
  const missing = missingFields(c.body, parseFields(c.fields));
  if (missing.length) throw new Error(`Fill in first: ${missing.map(fieldLabel).join(", ")}.`);
  const { contractPdf, contractFileName } = await import("./contract-pdf");
  const { driveFolder, driveUploadPdf, googleAccount } = await import("./google");
  if (!googleAccount()) throw new Error("Connect Google in Settings first.");
  const folderId = await driveFolder("Rapport Contracts");
  const file = await driveUploadPdf(folderId, contractFileName(c), await contractPdf({ ...c, status: "draft", sentAt: null }));
  const now = new Date();
  const to = parseFields(c.fields).clientEmail?.trim() || null;
  await db
    .update(contracts)
    .set({ status: "sent", signMethod: "google_esign", driveFolderId: folderId, driveFileId: file.id, signedFileId: null, sentAt: now, sentTo: to, updatedAt: now })
    .where(eq(contracts.id, id));
  if (c.contactId)
    await db.insert(activities).values({ type: "note", contactId: c.contactId, companyId: c.companyId, subject: `Contract sent for Google eSignature: ${c.title}`, body: to ? `To: ${to}` : null });
  await logChange({ entity: "contract", entityId: id, label: c.title, field: "status", before: c.status, after: "sent (Google eSignature)" });
  await logActivity({ department: "Sales Support", job: "Contracts", text: `Contract opened for Google eSignature${to ? ` (${to})` : ""}`, result: c.title, link: `/contracts/${id}` });
  refresh();
  return { url: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view` };
}

/** Looks for Google's signed copy now (also runs on its own whenever Contracts pages load). */
export async function checkSignatureNow(id: number) {
  const { checkGoogleSignature } = await import("./contract-esign");
  const r = await checkGoogleSignature(id);
  refresh();
  return r;
}

export async function setContractStatus(id: number, status: "draft" | "void") {
  const c = await db.query.contracts.findFirst({ where: eq(contracts.id, id) });
  if (!c) return;
  await db
    .update(contracts)
    .set({ status, ...(status === "draft" ? { signedAt: null, signedName: null, signedFileId: null, sentAt: null, signMethod: null, driveFileId: null } : {}), updatedAt: new Date() })
    .where(eq(contracts.id, id));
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

import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { activities, contacts, contracts, deals, subscriptions, type Contract } from "@/db/schema";
import { logActivity } from "./agent-feed";
import { PLAN_INFO } from "./billing-defs";
import { logChange } from "./change-log";
import { parseFields } from "./contract-defs";
import { fullName } from "./format";

/** Marks a contract signed and runs the follow-ups: client status, deal won, Billing row. */
export async function finalizeSigned(
  c: Contract,
  opts: { signedName?: string; signedAt?: Date; makeClient: boolean; addBilling: boolean; via?: string; signedFileId?: string | null; onSigned?: () => void },
) {
  const f = parseFields(c.fields);
  const signedName = opts.signedName?.trim() || f.clientName || "Client";
  const signedAt = opts.signedAt ?? new Date();
  await db
    .update(contracts)
    .set({ status: "signed", signedName, signedAt, ...(opts.signedFileId ? { signedFileId: opts.signedFileId } : {}), updatedAt: new Date() })
    .where(eq(contracts.id, c.id));
  opts.onSigned?.();
  await logChange({ entity: "contract", entityId: c.id, label: c.title, field: "status", before: c.status, after: "signed" });
  await logActivity({ department: "Sales Support", job: "Contracts", text: `Contract signed by ${signedName}${opts.via ? ` (${opts.via})` : ""}`, result: c.title, link: `/contracts/${c.id}` });

  if (c.contactId) {
    await db.insert(activities).values({
      type: "note",
      contactId: c.contactId,
      companyId: c.companyId,
      subject: `Contract signed: ${c.title}`,
      body: `Signed by ${signedName} on ${signedAt.toLocaleDateString()}${opts.via ? ` via ${opts.via}` : ""}.`,
    });
    if (opts.makeClient) {
      const contact = await db.query.contacts.findFirst({ where: eq(contacts.id, c.contactId) });
      if (contact && contact.status !== "client") {
        await db.update(contacts).set({ status: "client", updatedAt: new Date() }).where(eq(contacts.id, contact.id));
        await logChange({ entity: "contact", entityId: contact.id, label: fullName(contact), field: "status", before: contact.status, after: "client" });
      }
      if (c.dealId) await db.update(deals).set({ stage: "won", updatedAt: new Date() }).where(eq(deals.id, c.dealId));
    }
  }
  if (opts.addBilling) {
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
}

import Link from "next/link";
import { desc, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { companies, contacts, contracts } from "@/db/schema";
import { checkAllGoogleSignatures } from "@/lib/contract-esign";
import { ContactPicker } from "@/components/contracts/contact-picker";
import { CONTRACT_STATUS_COLORS, CONTRACT_STATUS_LABELS, parseFields } from "@/lib/contract-defs";
import { PLAN_INFO } from "@/lib/billing-defs";
import { Badge, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { date, fullName, relative } from "@/lib/format";

export const metadata = { title: "Contracts" };
export const dynamic = "force-dynamic";

export default async function ContractsPage() {
  await checkAllGoogleSignatures();
  const [rows, people] = await Promise.all([
    db
      .select({ c: contracts, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(contracts)
      .leftJoin(contacts, eq(contacts.id, contracts.contactId))
      .orderBy(desc(contracts.updatedAt)),
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, status: contacts.status, company: companies.name })
      .from(contacts)
      .leftJoin(companies, eq(companies.id, contacts.companyId))
      .where(ne(contacts.status, "do_not_contact"))
      .orderBy(desc(contacts.updatedAt), desc(contacts.id)),
  ]);
  const count = (s: string) => rows.filter((r) => r.c.status === s).length;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Contracts" subtitle="Build each client's service agreement from the approved template, send it from your Gmail, and track the signature." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Drafts" value={count("draft")} />
        <Stat label="Waiting to sign" value={count("sent")} />
        <Stat label="Signed" value={count("signed")} />
        <Stat label="Total" value={rows.length} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="All contracts" className="overflow-hidden lg:col-span-2">
          {rows.length ? (
            <ul className="divide-y divide-ink-700">
              {rows.map(({ c, firstName, lastName }) => {
                const f = parseFields(c.fields);
                return (
                  <li key={c.id}>
                    <Link href={`/contracts/${c.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-ink-850/60">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-white">{f.clientBusiness || c.title}</span>
                          <Badge>{PLAN_INFO[c.plan].label}</Badge>
                          <Badge className={CONTRACT_STATUS_COLORS[c.status]}>{CONTRACT_STATUS_LABELS[c.status]}</Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {firstName ? fullName({ firstName, lastName }) : f.clientName || "No contact"}
                          {c.status === "sent" && c.sentAt && ` · sent ${relative(c.sentAt)}${c.signMethod === "google_esign" ? " with Google eSignature" : ""}${c.sentTo ? ` to ${c.sentTo}` : ""}`}
                          {c.status === "signed" && c.signedAt && ` · signed ${date(c.signedAt)}`}
                          {c.status === "draft" && ` · edited ${relative(c.updatedAt)}`}
                        </p>
                      </div>
                      <span className="text-xs text-accent-300">Open →</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No contracts yet">Start one on the right, or from a contact&apos;s page.</Empty>
          )}
        </Card>
        <Card title="New contract">
          <ContactPicker people={people.map((p) => ({ id: p.id, name: fullName(p), company: p.company, status: p.status }))} />
        </Card>
      </div>
    </div>
  );
}

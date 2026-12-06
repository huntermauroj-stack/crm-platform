import Link from "next/link";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { contacts, contracts } from "@/db/schema";
import { createContract } from "@/lib/contract-actions";
import { CONTRACT_STATUS_COLORS, CONTRACT_STATUS_LABELS, parseFields } from "@/lib/contract-defs";
import { PLAN_INFO } from "@/lib/billing-defs";
import { Badge, Button, Card, Empty, PageHeader, Select, Stat } from "@/components/ui";
import { date, fullName, relative } from "@/lib/format";

export const metadata = { title: "Contracts" };
export const dynamic = "force-dynamic";

export default async function ContractsPage() {
  const [rows, people] = await Promise.all([
    db
      .select({ c: contracts, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(contracts)
      .leftJoin(contacts, eq(contacts.id, contracts.contactId))
      .orderBy(desc(contracts.updatedAt)),
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, status: contacts.status })
      .from(contacts)
      .where(inArray(contacts.status, ["opportunity", "lead", "client", "prospect"]))
      .orderBy(contacts.firstName),
  ]);
  const count = (s: string) => rows.filter((r) => r.c.status === s).length;
  const order: Record<string, number> = { opportunity: 0, lead: 1, client: 2, prospect: 3 };
  people.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));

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
                          {c.status === "sent" && c.sentAt && ` · sent ${relative(c.sentAt)} to ${c.sentTo}`}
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
          <form
            action={async (fd: FormData) => {
              "use server";
              await createContract(Number(fd.get("contactId")) || null);
            }}
            className="space-y-3 p-4"
          >
            <Select name="contactId" defaultValue="">
              <option value="">Blank (no contact)</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {fullName(p)} · {p.status}
                </option>
              ))}
            </Select>
            <p className="text-xs text-zinc-500">
              Rapport fills in the business, owner, email, phone, address and plan from the contact, their company and their latest deal. Your own details are remembered from the last contract.
            </p>
            <Button variant="primary" className="w-full">
              Build contract →
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

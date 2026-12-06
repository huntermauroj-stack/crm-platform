import { and, desc, eq, inArray, like, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import Link from "next/link";
import { companies, contacts, CONTACT_STATUSES, listMembers, lists, savedViews, type ContactStatus } from "@/db/schema";
import { deleteView, saveView } from "@/lib/view-actions";
import { Card, LinkButton, PageHeader, Select, Input, Button } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ContactsTable } from "@/components/contacts-table";
import { STATUS_LABELS } from "@/lib/labels";

export const metadata = { title: "Contacts" };

export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const status = typeof sp.status === "string" ? (sp.status as ContactStatus) : "";
  const listId = Number(sp.list) || null;
  const sort = typeof sp.sort === "string" ? sp.sort : "recent";
  const town = typeof sp.town === "string" ? sp.town.trim() : "";
  const trade = typeof sp.trade === "string" ? sp.trade.trim() : "";
  const minScore = Number(sp.minScore) || 0;
  const currentQuery = new URLSearchParams(
    Object.entries({ q, status, list: listId ? String(listId) : "", sort: sort === "recent" ? "" : sort, town, trade, minScore: minScore ? String(minScore) : "" }).filter(([, v]) => v),
  ).toString();

  const conds: SQL[] = [];
  if (q) {
    const pat = `%${q}%`;
    conds.push(
      or(
        like(contacts.firstName, pat),
        like(contacts.lastName, pat),
        like(sql`${contacts.firstName} || ' ' || coalesce(${contacts.lastName}, '')`, pat),
        like(contacts.email, pat),
        like(contacts.phone, pat),
        like(contacts.title, pat),
        like(contacts.tags, pat),
        like(companies.name, pat),
      )!,
    );
  }
  if (status && CONTACT_STATUSES.includes(status)) conds.push(eq(contacts.status, status));
  if (town) conds.push(or(like(contacts.location, `%${town}%`), like(companies.location, `%${town}%`))!);
  if (trade) conds.push(or(like(companies.industry, `%${trade}%`), like(contacts.tags, `%${trade}%`), like(companies.name, `%${trade}%`))!);
  if (minScore) conds.push(sql`coalesce(${contacts.leadScore}, 0) >= ${minScore}`);
  if (listId) {
    const members = db.select({ id: listMembers.contactId }).from(listMembers).where(eq(listMembers.listId, listId));
    conds.push(inArray(contacts.id, members));
  }

  const order =
    sort === "score"
      ? [desc(sql`coalesce(${contacts.leadScore}, 0)`), desc(contacts.createdAt)]
      : sort === "name"
      ? [contacts.firstName, contacts.lastName]
      : sort === "last_contacted"
        ? [desc(sql`coalesce(${contacts.lastContactedAt}, 0)`)]
        : sort === "follow_up"
          ? [sql`${contacts.nextFollowUpAt} is null`, contacts.nextFollowUpAt]
          : [desc(contacts.createdAt)];

  const [rows, allLists, counts, views] = await Promise.all([
    db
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
      .leftJoin(companies, eq(contacts.companyId, companies.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(...order)
      .limit(500),
    db.select({ id: lists.id, name: lists.name }).from(lists).orderBy(lists.name),
    db.select({ status: contacts.status, n: sql<number>`count(*)` }).from(contacts).groupBy(contacts.status),
    db.select().from(savedViews).where(eq(savedViews.page, "contacts")).orderBy(savedViews.name),
  ]);
  const total = counts.reduce((s, c) => s + c.n, 0);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Contacts"
        subtitle={`${total} total · ${counts.find((c) => c.status === "client")?.n ?? 0} clients · ${counts.find((c) => c.status === "prospect")?.n ?? 0} prospects`}
        actions={
          <>
            <LinkButton href="/import">
              <Icon name="upload" /> Import CSV
            </LinkButton>
            <LinkButton href="/contacts/new" variant="primary">
              <Icon name="plus" /> New contact
            </LinkButton>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">/ Views</span>
        <Link
          href="/contacts"
          className={`rounded-full px-3 py-1 text-xs ring-1 ring-inset ${currentQuery === "" ? "bg-accent-500/15 text-accent-200 ring-accent-500/40" : "bg-ink-850 text-zinc-400 ring-ink-600 hover:text-zinc-200"}`}
        >
          Everyone
        </Link>
        {views.map((v) => (
          <span
            key={v.id}
            className={`group inline-flex items-center rounded-full text-xs ring-1 ring-inset ${v.query === currentQuery ? "bg-accent-500/15 text-accent-200 ring-accent-500/40" : "bg-ink-850 text-zinc-400 ring-ink-600"}`}
          >
            <Link href={`/contacts?${v.query}`} className="py-1 pl-3 pr-1 hover:text-zinc-100">
              {v.name}
            </Link>
            <form action={deleteView.bind(null, v.id)}>
              <button className="py-1 pl-1 pr-2 text-zinc-600 hover:text-rose-300" title="Delete view">
                ×
              </button>
            </form>
          </span>
        ))}
      </div>

      <form className="mb-4 flex flex-wrap items-center gap-2">
        <Input name="q" defaultValue={q} placeholder="Search name, company, email, phone, tag…" className="max-w-sm" />
        <Select name="status" defaultValue={status} className="w-40">
          <option value="">All statuses</option>
          {CONTACT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
        <Select name="list" defaultValue={listId ?? ""} className="w-44">
          <option value="">Any list</option>
          {allLists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
        <Select name="sort" defaultValue={sort} className="w-44">
          <option value="recent">Newest first</option>
          <option value="score">Best leads first</option>
          <option value="name">Name A–Z</option>
          <option value="last_contacted">Last contacted</option>
          <option value="follow_up">Next follow-up</option>
        </Select>
        <Input name="town" defaultValue={town} placeholder="Town" className="w-32" />
        <Input name="trade" defaultValue={trade} placeholder="Trade" className="w-32" />
        <Input name="minScore" type="number" min={0} max={100} defaultValue={minScore || ""} placeholder="Min score" className="w-28" />
        <Button type="submit">Filter</Button>
        <span className="flex items-center gap-1">
          <Input name="viewName" placeholder="Name this view" className="w-40" />
          <Button type="submit" formAction={saveView.bind(null, "contacts")} variant="ghost" title="Saves these filters as a one-click view">
            Save view
          </Button>
        </span>
      </form>

      <Card>
        <ContactsTable rows={rows} lists={allLists} />
      </Card>
    </div>
  );
}

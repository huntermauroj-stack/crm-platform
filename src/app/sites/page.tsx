import Link from "next/link";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { contacts, sites } from "@/db/schema";
import { uptimeBySite } from "@/lib/site-monitor";
import { addClientSites, addSite, checkAllNow, checkSiteNow, removeSite } from "@/lib/site-actions";
import { Badge, Button, Card, cx, Empty, Field, Input, PageHeader, Select, Stat } from "@/components/ui";
import { date, fullName, relative } from "@/lib/format";

export const metadata = { title: "Client sites" };
export const dynamic = "force-dynamic";

function daysLeft(d: Date | null) {
  return d ? Math.floor((d.getTime() - Date.now()) / 86_400_000) : null;
}

function Expiry({ label, d }: { label: string; d: Date | null }) {
  const left = daysLeft(d);
  if (left == null) return <span className="text-zinc-600">{label} —</span>;
  return (
    <span className={cx(left < 0 ? "text-rose-300" : left <= 30 ? "text-amber-300" : "text-zinc-400")} title={date(d)}>
      {label} {left < 0 ? "expired" : `${left}d`}
    </span>
  );
}

export default async function SitesPage() {
  const [rows, uptime, people] = await Promise.all([
    db
      .select({ s: sites, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(sites)
      .leftJoin(contacts, eq(contacts.id, sites.contactId))
      .orderBy(sites.label, sites.url),
    uptimeBySite(30),
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(contacts)
      .where(inArray(contacts.status, ["client", "opportunity"]))
      .orderBy(contacts.firstName),
  ]);
  const down = rows.filter((r) => r.s.up === false);
  const expiring = rows.filter((r) => {
    const a = daysLeft(r.s.sslExpiresAt);
    const b = daysLeft(r.s.domainExpiresAt);
    return (a != null && a <= 30) || (b != null && b <= 30);
  });
  const avg = [...uptime.values()].filter((v): v is number => v != null);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Client sites"
        subtitle="Rapport checks every client site every 30 minutes while it's open: up or down, speed, SSL certificate and domain renewal."
        actions={
          <>
            <form action={addClientSites}>
              <Button size="sm" title="Adds every client whose company has a website domain">
                Add client sites
              </Button>
            </form>
            <form action={checkAllNow}>
              <Button size="sm" variant="primary">
                Check all now
              </Button>
            </form>
          </>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sites watched" value={rows.length} />
        <Stat label="Down now" value={down.length} hint={down.length ? down.map((d) => d.s.label ?? d.s.url).join(", ") : "all up"} />
        <Stat label="Uptime (30 days)" value={avg.length ? `${(avg.reduce((a, b) => a + b, 0) / avg.length).toFixed(2)}%` : "—"} />
        <Stat label="Renewals in 30 days" value={expiring.length} hint="SSL or domain" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Sites" className="overflow-hidden lg:col-span-2">
          {rows.length ? (
            <ul className="divide-y divide-ink-700">
              {rows.map(({ s, firstName, lastName }) => {
                const up = uptime.get(s.id);
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span
                      className={cx(
                        "size-2.5 shrink-0 rounded-full",
                        s.up == null ? "bg-zinc-600" : s.up ? "bg-emerald-400 shadow-[0_0_8px] shadow-emerald-400/70" : "animate-pulse bg-rose-500",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-white">{s.label ?? s.url}</span>
                        <a href={s.url} target="_blank" rel="noreferrer" className="truncate text-xs text-zinc-500 hover:text-accent-300">
                          {s.url.replace(/^https?:\/\//, "")}
                        </a>
                        {s.up === false && (
                          <Badge className="bg-rose-500/10 text-rose-300 ring-rose-500/30">
                            Down{s.downSince ? ` ${relative(s.downSince)}` : ""}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                        <span className="text-zinc-400">{s.responseMs != null ? `${s.responseMs} ms` : s.lastError ?? "not checked yet"}</span>
                        <span className="text-zinc-400">{up != null ? `${up.toFixed(1)}% up` : ""}</span>
                        <Expiry label="SSL" d={s.sslExpiresAt} />
                        <Expiry label="Domain" d={s.domainExpiresAt} />
                        {s.lastCheckedAt && <span className="text-zinc-600">checked {relative(s.lastCheckedAt)}</span>}
                        {s.contactId && firstName && (
                          <Link href={`/contacts/${s.contactId}`} className="text-zinc-500 hover:text-accent-300">
                            {fullName({ firstName, lastName })}
                          </Link>
                        )}
                      </p>
                    </div>
                    <form action={checkSiteNow.bind(null, s.id)}>
                      <Button size="sm" variant="ghost">
                        Check
                      </Button>
                    </form>
                    <form action={removeSite.bind(null, s.id)}>
                      <Button size="sm" variant="ghost" title="Stop watching">
                        ✕
                      </Button>
                    </form>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No sites yet">Add a client&apos;s site on the right, or press Add client sites.</Empty>
          )}
        </Card>
        <Card title="Watch a site" className="h-fit">
          <form action={addSite} className="space-y-3 p-4">
            <Field label="Website">
              <Input name="url" required placeholder="smithplumbing.com" />
            </Field>
            <Field label="Name">
              <Input name="label" placeholder="Smith Plumbing" />
            </Field>
            <Field label="Client">
              <Select name="contactId" defaultValue="">
                <option value="">None</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button variant="primary">Add and check</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

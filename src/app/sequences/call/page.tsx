import Link from "next/link";
import { and, desc, eq, inArray, isNull, lt, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { activities, companies, contacts, deals, listMembers, lists, scorecards, sequenceEnrollments, sequences } from "@/db/schema";
import { aiConfigured } from "@/lib/ai";
import { CallWorkspaceBox } from "@/components/call-workspace";
import { Avatar, Badge, Card, Empty, LinkButton } from "@/components/ui";
import { Icon } from "@/components/icons";
import { addDays, dateTime, fullName, initials, relative, startOfToday } from "@/lib/format";
import { findPreviewLink, findWebsite, findWebsiteIssue, mergeVars } from "@/lib/google-links";
import { parseLeadNotes } from "@/lib/lead-notes";
import { OUTCOME_COLORS, OUTCOME_LABELS, STAGE_LABELS, STATUS_COLORS, STATUS_LABELS } from "@/lib/labels";

export const metadata = { title: "Call workspace" };
export const dynamic = "force-dynamic";

const OPEN = ["prospect", "lead", "opportunity"] as const;

type Queue = { label: string; back: string; listId: number | null; ids: number[] };

/**
 * Who to call, in order. A call list keeps its own order and skips anyone already called on this pass.
 * A sequence (or "top leads") goes by call-first score and skips anyone you called or emailed today.
 */
async function loadQueue(q: string, skip: number[]): Promise<Queue | null> {
  const notSkipped = skip.length ? notInArray(contacts.id, skip) : undefined;
  const notToday: SQL = or(isNull(contacts.lastContactedAt), lt(contacts.lastContactedAt, startOfToday()))!;
  if (q.startsWith("list:")) {
    const listId = Number(q.slice(5));
    const list = await db.query.lists.findFirst({ where: eq(lists.id, listId) });
    if (!list) return null;
    const rows = await db
      .select({ id: contacts.id })
      .from(listMembers)
      .innerJoin(contacts, eq(contacts.id, listMembers.contactId))
      .where(and(eq(listMembers.listId, listId), eq(listMembers.done, false), notSkipped))
      .orderBy(listMembers.position);
    return { label: `Call list: ${list.name}`, back: `/lists/${listId}`, listId, ids: rows.map((r) => r.id) };
  }
  if (q.startsWith("seq:")) {
    const seqId = Number(q.slice(4));
    const seq = await db.query.sequences.findFirst({ where: eq(sequences.id, seqId) });
    if (!seq) return null;
    const rows = await db
      .select({ id: contacts.id })
      .from(sequenceEnrollments)
      .innerJoin(contacts, eq(contacts.id, sequenceEnrollments.contactId))
      .where(and(eq(sequenceEnrollments.sequenceId, seqId), eq(sequenceEnrollments.status, "active"), inArray(contacts.status, [...OPEN]), notToday, notSkipped))
      .orderBy(desc(contacts.leadScore), contacts.id);
    return { label: `Sequence: ${seq.name}`, back: "/sequences", listId: null, ids: rows.map((r) => r.id) };
  }
  // Top leads: best call-first score, not touched in the last week, with a phone number.
  const rows = await db
    .select({ id: contacts.id })
    .from(contacts)
    .leftJoin(companies, eq(companies.id, contacts.companyId))
    .where(
      and(
        inArray(contacts.status, [...OPEN]),
        or(isNull(contacts.lastContactedAt), lt(contacts.lastContactedAt, addDays(startOfToday(), -7))),
        sql`coalesce(${contacts.mobile}, ${contacts.phone}, ${companies.phone}) is not null`,
        notSkipped,
      ),
    )
    .orderBy(desc(contacts.leadScore), contacts.id)
    .limit(200);
  return { label: "Top leads by score", back: "/sequences", listId: null, ids: rows.map((r) => r.id) };
}

function ScoreRing({ score }: { score: number | null }) {
  const s = score ?? 0;
  const color = s >= 75 ? "text-emerald-300" : s >= 50 ? "text-accent-300" : "text-zinc-400";
  return (
    <div className="flex flex-col items-center" title="Call-first score: website problem, reviews, rating, owner's name">
      <div className={`text-3xl font-black tabular-nums ${color}`}>{score ?? "–"}</div>
      <div className="os-label text-[10px] text-zinc-500">score</div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="os-label text-[11px] text-zinc-500">{label}</div>
      <div className="mt-0.5 text-sm text-zinc-200">{children}</div>
    </div>
  );
}

export default async function CallWorkspacePage({ searchParams }: PageProps<"/sequences/call">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "top";
  const skip = (typeof sp.skip === "string" ? sp.skip : "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const queue = await loadQueue(q, skip);
  if (!queue) {
    return (
      <Card className="mx-auto max-w-xl">
        <Empty title="That call queue doesn't exist anymore">
          <Link href="/sequences" className="text-accent-300">
            Back to Sequences
          </Link>
        </Empty>
      </Card>
    );
  }

  const [currentId, nextId] = queue.ids;
  if (!currentId) {
    return (
      <div className="mx-auto max-w-2xl pt-16">
        <Card>
          <Empty title={`Nobody left to call in ${queue.label} right now 🎉`}>
            <div className="mt-4 flex justify-center gap-2">
              {skip.length > 0 && <LinkButton href={`/sequences/call?q=${encodeURIComponent(q)}`}>Bring back the {skip.length} you skipped</LinkButton>}
              <LinkButton href="/sequences" variant="primary">
                Back to Sequences
              </LinkButton>
            </div>
          </Empty>
        </Card>
      </div>
    );
  }

  const c = (await db.query.contacts.findFirst({ where: eq(contacts.id, currentId) }))!;
  const [company, history, openDeal, card, enrolls, upNext] = await Promise.all([
    c.companyId ? db.query.companies.findFirst({ where: eq(companies.id, c.companyId) }) : null,
    db.select().from(activities).where(eq(activities.contactId, c.id)).orderBy(desc(activities.occurredAt)).limit(8),
    db.query.deals.findFirst({ where: and(eq(deals.contactId, c.id), sql`${deals.stage} not in ('won','lost')`) }),
    db.query.scorecards.findFirst({ where: eq(scorecards.contactId, c.id), orderBy: desc(scorecards.createdAt) }),
    db
      .select({ name: sequences.name, step: sequenceEnrollments.step, status: sequenceEnrollments.status, nextAt: sequenceEnrollments.nextAt })
      .from(sequenceEnrollments)
      .innerJoin(sequences, eq(sequences.id, sequenceEnrollments.sequenceId))
      .where(eq(sequenceEnrollments.contactId, c.id)),
    nextId
      ? db
          .select({ firstName: contacts.firstName, lastName: contacts.lastName, company: companies.name, score: contacts.leadScore })
          .from(contacts)
          .leftJoin(companies, eq(companies.id, contacts.companyId))
          .where(eq(contacts.id, nextId))
          .then((r) => r[0])
      : null,
  ]);
  const phone = c.mobile ?? c.phone ?? company?.phone ?? null;
  const info = parseLeadNotes(c.notes);
  const preview = findPreviewLink(c.notes);
  const website = findWebsite(c.notes) || company?.domain || "";
  const issue = findWebsiteIssue(c.notes);
  const vars = mergeVars(c, company?.name ?? null);
  const skipHref = `/sequences/call?q=${encodeURIComponent(q)}&skip=${[...skip, c.id].join(",")}`;
  const angle = info.callAngle || info.openingLine;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={queue.back} className="text-xs text-zinc-500 hover:text-zinc-300">
            ← {queue.label}
          </Link>
          <p className="mt-0.5 text-xs text-zinc-400">
            {queue.ids.length} to go{skip.length ? ` · ${skip.length} skipped` : ""}
          </p>
        </div>
        {upNext && (
          <div className="rounded-full bg-ink-900/70 px-3 py-1.5 text-xs text-zinc-400 ring-1 ring-ink-700">
            Up next: <span className="text-zinc-200">{upNext.company ?? fullName(upNext)}</span>
            {upNext.score != null && <span className="ml-1 tabular-nums text-accent-300">{upNext.score}</span>}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="flex min-w-0 items-start gap-4">
                <Avatar text={initials(c)} className="size-14 text-lg" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/contacts/${c.id}`} className="text-2xl font-semibold tracking-tight text-white hover:text-accent-300">
                      {company?.name ?? fullName(c)}
                    </Link>
                    <Badge className={STATUS_COLORS[c.status]}>{STATUS_LABELS[c.status]}</Badge>
                  </div>
                  <p className="text-sm text-zinc-300">
                    {fullName(c)}
                    {c.title && c.title !== fullName(c) && <span className="text-zinc-500"> · {c.title}</span>}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    {[company?.industry, c.location ?? company?.location].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Last contact {relative(c.lastContactedAt)}
                    {openDeal && ` · deal: ${STAGE_LABELS[openDeal.stage]}`}
                  </p>
                </div>
              </div>
              <ScoreRing score={c.leadScore} />
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-ink-850 p-3 ring-1 ring-ink-700">
              <div className="flex-1">
                <div className="os-label text-[11px] text-zinc-500">Phone</div>
                <div className="whitespace-nowrap text-2xl font-semibold tabular-nums tracking-tight text-emerald-300">{phone ?? "No phone on file"}</div>
              </div>
              {/* Placeholder until Hunter has a dialer: it stays in the layout but doesn't call anything yet. */}
              <button
                type="button"
                disabled
                title="Ready for your dialer. For now, dial the number on your phone."
                className="inline-flex cursor-not-allowed items-center gap-2 rounded-full bg-emerald-400/20 px-5 py-2.5 text-sm font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-400/40"
              >
                <Icon name="phone" className="size-4" /> Dial
                <span className="rounded bg-ink-900/60 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">dialer coming</span>
              </button>
            </div>

            {angle && (
              <div className="mt-4 rounded-xl bg-accent-500/10 p-3 ring-1 ring-accent-500/30">
                <div className="os-label text-[11px] text-accent-300">{info.callAngle ? "Call angle" : "Opening line"}</div>
                <p className="mt-1 text-[15px] leading-relaxed text-zinc-100">{angle}</p>
              </div>
            )}

            <div className="mt-4 grid gap-4 border-t border-ink-700 pt-4 sm:grid-cols-2">
              <Fact label="Google reviews">
                {info.rating != null ? (
                  <>
                    <span className="font-semibold text-amber-300">{info.rating.toFixed(1)} ★</span> · {info.reviews} reviews
                    {info.lastReview && <span className="block text-xs text-zinc-500">Last review {info.lastReview.toLowerCase()}</span>}
                  </>
                ) : (
                  <span className="text-zinc-500">Not on file</span>
                )}
              </Fact>
              <Fact label="Website">
                {info.leadType ? <span>{info.leadType.replace(/\s*\(.*\)\s*$/, "")}</span> : website ? <span>Has a site</span> : <span className="text-zinc-500">Unknown</span>}
                {issue && <span className="block text-xs text-rose-300">{issue}</span>}
                {website && (
                  <a href={website.startsWith("http") ? website : `https://${website}`} target="_blank" rel="noreferrer" className="block truncate text-xs text-sky-300 hover:underline">
                    {website}
                  </a>
                )}
              </Fact>
              <Fact label="Free preview">
                {preview ? (
                  <a href={preview} target="_blank" rel="noreferrer" className="break-all text-sky-300 hover:underline">
                    {preview.replace(/^https?:\/\//, "")}
                  </a>
                ) : (
                  <span className="text-zinc-500">None built yet</span>
                )}
              </Fact>
              {(info.years || card) && (
                <Fact label={card ? "Visibility scorecard" : "Years in business"}>
                  {card ? (
                    <Link href={`/scorecards`} className="hover:text-accent-300">
                      <span className="font-semibold">{card.total ?? "–"}/100</span>
                      {card.picks && <span className="block text-xs text-zinc-500">AI picks instead: {card.picks}</span>}
                    </Link>
                  ) : (
                    info.years
                  )}
                </Fact>
              )}
              {card && info.years && <Fact label="Years in business">{info.years}</Fact>}
              {enrolls.length > 0 && (
                <Fact label="Email follow-ups">
                  {enrolls.map((e, i) => (
                    <span key={i} className="block text-xs">
                      {e.name}: {e.status}
                      {e.status === "active" && e.nextAt && ` · next ${dateTime(e.nextAt)}`}
                    </span>
                  ))}
                </Fact>
              )}
            </div>

            {(c.painPoints || info.rest) && (
              <div className="mt-4 grid gap-4 border-t border-ink-700 pt-4 sm:grid-cols-2">
                {c.painPoints && (
                  <Fact label="Pain points">
                    <span className="whitespace-pre-wrap">{c.painPoints}</span>
                  </Fact>
                )}
                {info.rest && (
                  <Fact label="Notes">
                    <span className="line-clamp-[10] whitespace-pre-wrap text-zinc-300">{info.rest}</span>
                  </Fact>
                )}
              </div>
            )}
          </Card>

          <Card title="History">
            {history.length ? (
              <ul className="divide-y divide-ink-700/60">
                {history.map((a) => (
                  <li key={a.id} className="px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-zinc-300">{a.type}</span>
                      {a.outcome && <Badge className={OUTCOME_COLORS[a.outcome]}>{OUTCOME_LABELS[a.outcome]}</Badge>}
                      {a.subject && !a.outcome && <span className="truncate text-zinc-400">{a.subject}</span>}
                      <span className="text-zinc-500">{dateTime(a.occurredAt)}</span>
                    </div>
                    {a.body && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-zinc-400">{a.body}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="First touch" />
            )}
          </Card>
        </div>

        <div className="lg:col-span-2">
          <CallWorkspaceBox
            key={c.id}
            lead={{ contactId: c.id, email: c.email, first: vars.first, company: vars.company, preview, issue }}
            listId={queue.listId}
            skipHref={skipHref}
            aiReady={aiConfigured()}
          />
        </div>
      </div>
    </div>
  );
}

import Link from "next/link";
import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { contacts, lists, sequenceEnrollments, sequences } from "@/db/schema";
import { parseSteps } from "@/lib/sequence-defs";
import { addStarterSequence, deleteSequence, enroll, runSequencesNow, stopEnrollment, toggleSequence } from "@/lib/sequence-actions";
import { isDepartmentPaused } from "@/lib/automations-config";
import { SequenceEditor, SequenceEditToggle } from "@/components/sequence-editor";
import { Badge, Button, Card, cx, Empty, Field, Input, PageHeader, Select } from "@/components/ui";
import { dateTime, fullName } from "@/lib/format";

export const metadata = { title: "Sequences" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  active: "bg-accent-500/10 text-accent-300 ring-accent-500/30",
  replied: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
  finished: "bg-ink-800 text-zinc-400 ring-ink-600",
  stopped: "bg-ink-800 text-zinc-500 ring-ink-600",
  error: "bg-rose-500/10 text-rose-300 ring-rose-500/30",
};

export default async function SequencesPage() {
  const recent = db.select({ id: sequenceEnrollments.id }).from(sequenceEnrollments).orderBy(desc(sequenceEnrollments.startedAt)).limit(500);
  // A send awaiting review has an error but no end date. Keep it visible even on older enrollments.
  const needsReview = and(eq(sequenceEnrollments.status, "error"), isNull(sequenceEnrollments.endedAt), isNotNull(sequenceEnrollments.lastError));
  const [seqs, enrolls, listRows, countRows] = await Promise.all([
    db.select().from(sequences).orderBy(sequences.id),
    db
      .select({ e: sequenceEnrollments, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(sequenceEnrollments)
      .innerJoin(contacts, eq(contacts.id, sequenceEnrollments.contactId))
      .where(or(inArray(sequenceEnrollments.id, recent), needsReview))
      .orderBy(desc(sequenceEnrollments.startedAt)),
    db.select({ id: lists.id, name: lists.name }).from(lists).orderBy(lists.name),
    db
      .select({ sequenceId: sequenceEnrollments.sequenceId, status: sequenceEnrollments.status, n: sql<number>`count(*)` })
      .from(sequenceEnrollments)
      .groupBy(sequenceEnrollments.sequenceId, sequenceEnrollments.status),
  ]);
  const counts = new Map<string, number>(countRows.map((r) => [`${r.sequenceId}:${r.status}`, r.n]));
  const countFor = (id: number, status: string) => counts.get(`${id}:${status}`) ?? 0;
  const paused = isDepartmentPaused("Sales Support");

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Sequences"
        subtitle="Automatic follow-up emails from your Gmail. Each person stops getting them the moment they reply, book, or you log a call. Sends only on weekdays 8 AM to 6 PM, within your daily email limit."
        actions={
          <form action={runSequencesNow}>
            <Button size="sm" title="Sends anything due right now (ignores the weekday 8-6 window)">
              Send due now
            </Button>
          </form>
        }
      />
      {paused && (
        <div className="mb-4 rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-200 ring-1 ring-amber-500/30">
          Sales Support is paused on the Automations page, so no follow-ups will send.
        </div>
      )}
      <Card className="mb-6 overflow-hidden">
        <form action="/sequences/call" className="flex flex-wrap items-end gap-3 bg-gradient-to-r from-accent-500/10 via-transparent to-fuchsia-500/10 p-4">
          <div className="min-w-56 flex-1">
            <div className="text-lg font-bold text-white">Call workspace</div>
            <p className="text-xs text-zinc-400">One screen per lead: score, call angle, reviews, website issue, notes and history, a ready-to-edit email, and a quick call log. Save and it loads the next lead.</p>
          </div>
          <Field label="Call through" className="min-w-64">
            <Select name="q" defaultValue="top">
              <option value="top">Top leads by score (not touched in 7 days)</option>
              {seqs.map((s) => (
                <option key={s.id} value={`seq:${s.id}`}>
                  Sequence: {s.name} ({countFor(s.id, "active")} active)
                </option>
              ))}
              {listRows.map((l) => (
                <option key={l.id} value={`list:${l.id}`}>
                  List: {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button variant="primary">Start calling →</Button>
        </form>
      </Card>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {seqs.map((s) => {
            const steps = parseSteps(s.steps);
            const mine = enrolls.filter((x) => x.e.sequenceId === s.id);
            const count = (st: string) => countFor(s.id, st);
            return (
              <Card
                key={s.id}
                title={
                  <span className="flex items-center gap-2">
                    {s.name} {!s.active && <Badge className="bg-amber-500/10 text-amber-300 ring-amber-500/30">Paused</Badge>}
                  </span>
                }
                action={
                  <div className="flex gap-1">
                    <form action={toggleSequence.bind(null, s.id)}>
                      <Button size="sm" variant="ghost">
                        {s.active ? "Pause" : "Resume"}
                      </Button>
                    </form>
                    <form action={deleteSequence.bind(null, s.id)}>
                      <Button size="sm" variant="ghost">
                        Delete
                      </Button>
                    </form>
                  </div>
                }
              >
                <div className="space-y-3 p-4">
                  <ol className="space-y-1 text-xs text-zinc-400">
                    {steps.map((st, i) => (
                      <li key={i}>
                        <span className="mr-1.5 inline-block size-1.5 bg-accent-400 align-middle" />
                        Day +{st.days}: <span className="text-zinc-200">{st.subject || "Re: (last subject)"}</span> · {st.body.slice(0, 80)}
                        {st.body.length > 80 ? "…" : ""}
                      </li>
                    ))}
                  </ol>
                  <SequenceEditToggle id={s.id} name={s.name} steps={steps} />
                  <p className="text-xs text-zinc-500">
                    {count("active")} active · {count("replied")} replied · {count("finished")} finished · {count("stopped") + count("error")} stopped
                  </p>
                  <form action={enroll.bind(null, s.id)} className="flex flex-wrap items-end gap-2 rounded-lg bg-ink-850 p-3 ring-1 ring-ink-700">
                    <Field label="Enroll" className="min-w-60 flex-1">
                      <Select name="source" defaultValue="no_reply">
                        <option value="no_reply">Everyone I emailed who hasn&apos;t replied</option>
                        {listRows.map((l) => (
                          <option key={l.id} value={`list:${l.id}`}>
                            List: {l.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="…emailed at least (days ago)" className="w-40">
                      <Input name="days" type="number" min={1} defaultValue={3} />
                    </Field>
                    <Button size="sm" variant="primary" title="Only prospects, leads and opportunities with an email address are enrolled">
                      Enroll
                    </Button>
                  </form>
                  {mine.length > 0 && (
                    <ul className="max-h-72 divide-y divide-ink-700 overflow-y-auto rounded-lg ring-1 ring-ink-700">
                      {mine.map(({ e, firstName, lastName }) => (
                        <li key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs">
                          <Link href={`/contacts/${e.contactId}`} className="font-medium text-zinc-200 hover:text-accent-300">
                            {fullName({ firstName, lastName })}
                          </Link>
                          <Badge className={STATUS[e.status]}>{e.status}</Badge>
                          <span className="text-zinc-500">
                            email {Math.min(e.step + 1, steps.length)} of {steps.length}
                            {e.status === "active" && e.nextAt && ` · next ${dateTime(e.nextAt)}`}
                          </span>
                          {e.lastError && <span className="text-rose-300">{e.lastError}</span>}
                          <span className="flex-1" />
                          {(e.status === "active" || (e.status === "error" && !e.endedAt && e.lastError)) && (
                            <form action={stopEnrollment.bind(null, e.id)}>
                              <button className={cx("text-zinc-500 hover:text-rose-300")}>Stop</button>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            );
          })}
          {!seqs.length && (
            <Card>
              <Empty title="No sequences yet">
                <form action={addStarterSequence} className="mt-3">
                  <Button size="sm" variant="primary">
                    Add the preview follow-up sequence
                  </Button>
                </form>
              </Empty>
            </Card>
          )}
        </div>
        <Card title="New sequence" className="h-fit">
          <SequenceEditor id={null} />
        </Card>
      </div>
    </div>
  );
}

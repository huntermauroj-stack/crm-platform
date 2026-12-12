import Link from "next/link";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { contacts, PROJECT_STAGES, projects, projectSteps } from "@/db/schema";
import { PROJECT_STAGE_LABELS } from "@/lib/delivery-defs";
import { addStep, approveGoLive, deleteProject, moveProject, newProject, projectsFromWonDeals, toggleStep } from "@/lib/delivery-actions";
import { Badge, Button, Card, cx, Field, Input, PageHeader, Select } from "@/components/ui";
import { date, fullName, isPast } from "@/lib/format";

export const metadata = { title: "Delivery" };
export const dynamic = "force-dynamic";

export default async function DeliveryPage() {
  const [rows, steps, people] = await Promise.all([
    db
      .select({ p: projects, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(projects)
      .leftJoin(contacts, eq(contacts.id, projects.contactId))
      .orderBy(projects.dueAt),
    db.select().from(projectSteps).orderBy(projectSteps.position, projectSteps.id),
    db
      .select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName })
      .from(contacts)
      .where(inArray(contacts.status, ["client", "opportunity"]))
      .orderBy(contacts.firstName),
  ]);

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Delivery"
        subtitle="Every client site from signed contract to live, with the same checklist each time. Going live needs your OK."
        actions={
          <form action={projectsFromWonDeals}>
            <Button size="sm" title="Starts a project for each won deal that doesn't have one">
              Start projects for won deals
            </Button>
          </form>
        }
      />

      <div className="grid gap-4 xl:grid-cols-5 lg:grid-cols-3 md:grid-cols-2">
        {PROJECT_STAGES.map((stage, si) => {
          const inStage = rows.filter((r) => r.p.stage === stage);
          return (
            <div key={stage} className="min-w-0">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">/ {PROJECT_STAGE_LABELS[stage]}</span>
                <span className="text-xs text-zinc-500">{inStage.length}</span>
              </div>
              <div className="space-y-3">
                {inStage.map(({ p, firstName, lastName }) => {
                  const mine = steps.filter((s) => s.projectId === p.id);
                  const here = mine.filter((s) => s.stage === stage);
                  const pct = mine.length ? Math.round((mine.filter((s) => s.doneAt).length / mine.length) * 100) : 0;
                  const next = PROJECT_STAGES[si + 1];
                  const prev = PROJECT_STAGES[si - 1];
                  const blocked = next === "live" && !p.approvedAt;
                  return (
                    <Card key={p.id} className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-white">{p.name}</div>
                          <div className="text-[11px] text-zinc-500">
                            {p.contactId && firstName ? (
                              <Link href={`/contacts/${p.contactId}`} className="hover:text-accent-300">
                                {fullName({ firstName, lastName })}
                              </Link>
                            ) : null}
                            {p.dueAt && stage !== "live" && (
                              <span className={cx(isPast(p.dueAt) && "text-rose-300")}> · due {date(p.dueAt)}</span>
                            )}
                          </div>
                        </div>
                        {p.approvedAt && stage !== "live" && <Badge className="bg-emerald-500/10 text-emerald-300 ring-emerald-500/30">OK&apos;d</Badge>}
                      </div>
                      <div className="mt-2 h-1 rounded-full bg-ink-800">
                        <div className="h-1 rounded-full bg-gradient-to-r from-accent-500 to-fuchsia-500" style={{ width: `${pct}%` }} />
                      </div>
                      <ul className="mt-2 space-y-1">
                        {here.map((s) => (
                          <li key={s.id}>
                            <form action={toggleStep.bind(null, s.id)}>
                              <button className="flex w-full items-start gap-2 text-left text-xs">
                                <span
                                  className={cx(
                                    "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-sm ring-1 ring-inset",
                                    s.doneAt ? "bg-accent-500 text-white ring-accent-500" : "ring-ink-600",
                                  )}
                                >
                                  {s.doneAt ? "✓" : ""}
                                </span>
                                <span className={cx(s.doneAt ? "text-zinc-500 line-through" : "text-zinc-300")}>{s.title}</span>
                              </button>
                            </form>
                          </li>
                        ))}
                      </ul>
                      <form action={addStep.bind(null, p.id, stage)} className="mt-2">
                        <input
                          name="title"
                          placeholder="+ add step"
                          className="w-full rounded bg-transparent px-1 py-0.5 text-xs text-zinc-300 placeholder:text-zinc-600 focus:bg-ink-850 focus:outline-none"
                        />
                      </form>
                      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-ink-700 pt-2">
                        {p.previewUrl && (
                          <a href={p.previewUrl} target="_blank" rel="noreferrer" className="px-1 text-[11px] text-accent-300 hover:underline">
                            Preview
                          </a>
                        )}
                        <Link href={`/builds?projectId=${p.id}`} className="px-1 text-[11px] text-zinc-400 hover:text-accent-300 hover:underline">
                          Build
                        </Link>
                        {p.liveUrl && (
                          <a href={p.liveUrl} target="_blank" rel="noreferrer" className="px-1 text-[11px] text-emerald-300 hover:underline">
                            Live
                          </a>
                        )}
                        <span className="flex-1" />
                        {prev && (
                          <form action={moveProject.bind(null, p.id, prev)}>
                            <Button size="sm" variant="ghost" title={`Back to ${PROJECT_STAGE_LABELS[prev]}`}>
                              ←
                            </Button>
                          </form>
                        )}
                        {(stage === "review" || next === "live") && (
                          <form action={approveGoLive.bind(null, p.id)}>
                            <Button size="sm" variant={p.approvedAt ? "ghost" : "success"} title="Your OK before the site goes live">
                              {p.approvedAt ? "Undo OK" : "OK to launch"}
                            </Button>
                          </form>
                        )}
                        {next && (
                          <form action={moveProject.bind(null, p.id, next)}>
                            <Button size="sm" disabled={blocked} title={blocked ? "Give your OK to launch first" : `Move to ${PROJECT_STAGE_LABELS[next]}`}>
                              {PROJECT_STAGE_LABELS[next]} →
                            </Button>
                          </form>
                        )}
                        {stage === "live" && (
                          <form action={deleteProject.bind(null, p.id)}>
                            <Button size="sm" variant="ghost" title="Remove from the board">
                              ✕
                            </Button>
                          </form>
                        )}
                      </div>
                    </Card>
                  );
                })}
                {stage === "kickoff" && (
                  <Card className="p-3">
                    <form action={newProject} className="space-y-2">
                      <Field label="New project">
                        <Select name="contactId" defaultValue="">
                          <option value="">Pick a client</option>
                          {people.map((x) => (
                            <option key={x.id} value={x.id}>
                              {fullName(x)}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Input name="name" placeholder="Name (optional)" />
                      <Button size="sm" variant="primary">
                        Start project
                      </Button>
                    </form>
                  </Card>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

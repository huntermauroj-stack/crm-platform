import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRules, automationRuns, contacts, deals, lists } from "@/db/schema";
import { DEPARTMENTS, parseActions, RULE_TEMPLATES, TRIGGERS, type TriggerKey } from "@/lib/automation-defs";
import { addTemplateRule, runChecksNow, setAllPaused, toggleDepartmentPause } from "@/lib/automation-actions";
import { isAllPaused, pausedDepartments } from "@/lib/automations-config";
import { AutomationEditor } from "@/components/automation-editor";
import { AutomationRuleCard } from "@/components/automation-rule-card";
import { Badge, Button, Card, cx, Empty, PageHeader } from "@/components/ui";
import { fullName, relative } from "@/lib/format";

export const metadata = { title: "Automations" };
export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  const [rules, runs, listRows] = await Promise.all([
    db.select().from(automationRules).orderBy(automationRules.department, automationRules.id),
    db
      .select({
        id: automationRuns.id,
        ok: automationRuns.ok,
        detail: automationRuns.detail,
        createdAt: automationRuns.createdAt,
        rule: automationRules.name,
        department: automationRules.department,
        contactId: automationRuns.contactId,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        deal: deals.name,
      })
      .from(automationRuns)
      .innerJoin(automationRules, eq(automationRules.id, automationRuns.ruleId))
      .leftJoin(contacts, eq(contacts.id, automationRuns.contactId))
      .leftJoin(deals, eq(deals.id, automationRuns.dealId))
      .orderBy(desc(automationRuns.createdAt), desc(automationRuns.id))
      .limit(40),
    db.select({ id: lists.id, name: lists.name }).from(lists).orderBy(lists.name),
  ]);
  const allPaused = isAllPaused();
  const pausedDepts = pausedDepartments();
  const added = new Set(rules.map((r) => r.name));
  const templates = RULE_TEMPLATES.filter((t) => !added.has(t.name));

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Automations"
        subtitle="When something happens in Rapport, these rules do the follow-up work for you. Every run is logged below."
        actions={
          <>
            <form action={runChecksNow}>
              <Button size="sm" title="Time-based rules are checked every 30 minutes. This checks them now.">
                Run time checks now
              </Button>
            </form>
            <form action={setAllPaused.bind(null, !allPaused)}>
              <Button size="sm" variant={allPaused ? "success" : "danger"}>
                {allPaused ? "Resume all" : "Stop all"}
              </Button>
            </form>
          </>
        }
      />

      {allPaused && (
        <div className="mb-4 rounded-lg bg-amber-500/10 px-4 py-3 text-sm text-amber-200 ring-1 ring-amber-500/30">
          All automations are stopped. Nothing will run until you press Resume all.
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">/ Departments</span>
        {DEPARTMENTS.map((d) => {
          const paused = pausedDepts.includes(d);
          const n = rules.filter((r) => r.department === d && r.enabled).length;
          return (
            <form key={d} action={toggleDepartmentPause.bind(null, d)}>
              <button
                className={cx(
                  "rounded-full px-3 py-1 text-xs ring-1 ring-inset transition-colors",
                  paused ? "bg-amber-500/10 text-amber-300 ring-amber-500/30" : "bg-ink-850 text-zinc-300 ring-ink-600 hover:bg-ink-800",
                )}
                title={paused ? "Paused: click to resume" : "Running: click to pause this department's rules"}
              >
                {paused ? "❚❚ " : "● "}
                {d} <span className="text-zinc-500">({n})</span>
              </button>
            </form>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {rules.length ? (
            DEPARTMENTS.filter((d) => rules.some((r) => r.department === d)).map((d) => (
              <Card key={d} title={d} className="divide-y divide-ink-700 overflow-hidden">
                {rules
                  .filter((r) => r.department === d)
                  .map((r) => (
                    <AutomationRuleCard
                      key={r.id}
                      rule={{
                        id: r.id,
                        name: r.name,
                        department: r.department,
                        trigger: (r.trigger in TRIGGERS ? r.trigger : "deal_stage") as TriggerKey,
                        triggerValue: r.triggerValue,
                        days: r.days,
                        onlyStatus: r.onlyStatus,
                        onlyTag: r.onlyTag,
                        actions: parseActions(r.actions),
                      }}
                      enabled={r.enabled}
                      runCount={r.runCount}
                      lastRun={r.lastRunAt ? relative(r.lastRunAt) : null}
                      paused={allPaused || pausedDepts.includes(r.department)}
                      lists={listRows}
                    />
                  ))}
              </Card>
            ))
          ) : (
            <Card>
              <Empty title="No rules yet">Add a starter rule on the right, or build your own below.</Empty>
            </Card>
          )}

          <Card title="New rule">
            <AutomationEditor lists={listRows} />
          </Card>
        </div>

        <div className="space-y-6">
          {templates.length > 0 && (
            <Card title="Starter rules" className="divide-y divide-ink-700">
              {templates.map((t) => (
                <div key={t.key} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-white">{t.name}</div>
                      <p className="mt-0.5 text-xs text-zinc-400">{t.why}</p>
                      <Badge className="mt-1.5 bg-ink-800 text-zinc-400 ring-ink-600">{t.department}</Badge>
                    </div>
                    <form action={addTemplateRule.bind(null, t.key)}>
                      <Button size="sm" variant="primary">
                        Add
                      </Button>
                    </form>
                  </div>
                </div>
              ))}
            </Card>
          )}

          <Card title="Recent runs" action={<Link href="/changes" className="text-xs text-accent-300 hover:underline">Change log</Link>}>
            {runs.length ? (
              <ul className="divide-y divide-ink-700">
                {runs.map((r) => (
                  <li key={r.id} className="px-4 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cx("font-medium", r.ok ? "text-zinc-200" : "text-rose-300")}>{r.rule}</span>
                      <span className="shrink-0 text-zinc-500">{relative(r.createdAt)}</span>
                    </div>
                    {(r.firstName || r.deal) && (
                      <div className="text-zinc-400">
                        {r.contactId && r.firstName ? (
                          <Link href={`/contacts/${r.contactId}`} className="hover:text-accent-300">
                            {fullName({ firstName: r.firstName, lastName: r.lastName })}
                          </Link>
                        ) : (
                          r.deal
                        )}
                      </div>
                    )}
                    <div className="mt-0.5 text-zinc-500">{r.detail}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing has run yet" />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

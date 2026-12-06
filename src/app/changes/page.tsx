import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { changeLog, type ChangeLogEntry } from "@/db/schema";
import { undoChange } from "@/lib/change-actions";
import { Badge, Button, Card, cx, Empty, PageHeader } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { STAGE_LABELS, STATUS_LABELS } from "@/lib/labels";

export const metadata = { title: "Change log" };
export const dynamic = "force-dynamic";

const ACTORS: Record<string, string> = { you: "You", automation: "Automation", sync: "Sync", agent: "Agent", form: "Website form" };
const ACTOR_COLORS: Record<string, string> = {
  you: "bg-ink-800 text-zinc-300 ring-ink-600",
  automation: "bg-accent-500/10 text-accent-300 ring-accent-500/30",
  sync: "bg-sky-500/10 text-sky-300 ring-sky-500/30",
  agent: "bg-violet-500/10 text-violet-300 ring-violet-500/30",
  form: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
};

function pretty(field: string, v: string | null) {
  if (v == null || v === "") return "—";
  if (field.endsWith("status")) return STATUS_LABELS[v as keyof typeof STATUS_LABELS] ?? v;
  if (field.endsWith("stage") || field === "created" || field === "deleted") return STAGE_LABELS[v as keyof typeof STAGE_LABELS] ?? v;
  return v;
}

function href(c: ChangeLogEntry) {
  if (!c.entityId || c.field === "deleted") return null;
  if (c.entity === "contact") return `/contacts/${c.entityId}`;
  if (c.entity === "deal") return "/pipeline";
  if (c.entity === "task") return "/tasks";
  if (c.entity === "contract") return `/contracts/${c.entityId}`;
  return null;
}

const UNDOABLE = new Set(["contact:status", "contact:tags", "deal:stage"]);

export default async function ChangesPage({ searchParams }: PageProps<"/changes">) {
  const sp = await searchParams;
  const who = typeof sp.who === "string" ? sp.who : null;
  const rows = await db
    .select()
    .from(changeLog)
    .where(who ? eq(changeLog.actor, who) : undefined)
    .orderBy(desc(changeLog.createdAt), desc(changeLog.id))
    .limit(300);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Change log" subtitle="Who changed what, newest first. Status, tag and stage changes can be undone." />
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        {[null, "you", "automation", "agent", "sync", "form"].map((a) => (
          <Link
            key={a ?? "all"}
            href={a ? `/changes?who=${a}` : "/changes"}
            className={cx("rounded-full px-3 py-1 ring-1 ring-inset", who === a ? "bg-accent-500/15 text-accent-200 ring-accent-500/40" : "bg-ink-850 text-zinc-400 ring-ink-600 hover:text-zinc-200")}
          >
            {a ? ACTORS[a] : "Everyone"}
          </Link>
        ))}
      </div>
      <Card>
        {rows.length ? (
          <ul className="divide-y divide-ink-700">
            {rows.map((c) => {
              const link = href(c);
              const canUndo = !c.undoneAt && c.before != null && UNDOABLE.has(`${c.entity}:${c.field}`);
              return (
                <li key={c.id} className={cx("flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm", c.undoneAt && "opacity-50")}>
                  <Badge className={ACTOR_COLORS[c.actor] ?? ACTOR_COLORS.you}>{c.actorName ? `${ACTORS[c.actor] ?? c.actor}: ${c.actorName}` : (ACTORS[c.actor] ?? c.actor)}</Badge>
                  <div className="min-w-0 flex-1">
                    <span className="text-zinc-500">{c.entity} </span>
                    {link ? (
                      <Link href={link} className="font-medium text-zinc-100 hover:text-accent-300">
                        {c.label ?? `#${c.entityId}`}
                      </Link>
                    ) : (
                      <span className="font-medium text-zinc-100">{c.label ?? `#${c.entityId}`}</span>
                    )}
                    <span className="text-zinc-400">
                      {" "}
                      · {c.field}
                      {(c.before != null || c.after != null) && c.field !== "created" && c.field !== "deleted" && (
                        <>
                          : {pretty(c.field, c.before)} → <span className="text-zinc-200">{pretty(c.field, c.after)}</span>
                        </>
                      )}
                    </span>
                    {c.undoneAt && <span className="ml-2 text-xs text-zinc-500">(undone)</span>}
                  </div>
                  <span className="text-xs text-zinc-500">{dateTime(c.createdAt)}</span>
                  {canUndo && (
                    <form action={undoChange.bind(null, c.id)}>
                      <Button size="sm" variant="ghost">
                        Undo
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty title="No changes recorded yet">Status changes, deal moves, new and deleted records, and everything automations do will show up here.</Empty>
        )}
      </Card>
    </div>
  );
}

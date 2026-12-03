import Link from "next/link";
import { Badge, Button, Card } from "@/components/ui";
import { Icon } from "@/components/icons";
import { createListFromService } from "@/lib/problem-actions";
import type { ServiceSummary, Signal } from "@/lib/service-signals";
import { date } from "@/lib/format";

const KIND_LABEL = { notes: "call notes", transcript: "recording", problem: "problem", contact: "contact notes" } as const;

const ACCENT: Record<string, string> = {
  receptionist: "text-sky-300",
  followup: "text-amber-300",
  gpt: "text-fuchsia-300",
  automation: "text-emerald-300",
};

/** One sentence often matches several reasons; show it once. */
function distinctQuotes(signals: Signal[]) {
  const seen = new Set<string>();
  return signals.filter((s) => {
    const k = `${s.contactId}|${s.quote}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** "What owners keep bringing up": one card per future service, with who raised it and their words. */
export function ServiceDemand({ summaries, names }: { summaries: ServiceSummary[]; names: Map<number, string> }) {
  const any = summaries.some((s) => s.mentions > 0);
  return (
    <section className="mb-8">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-white">
        <Icon name="sparkles" className="size-4 text-accent-300" /> What owners keep bringing up
      </h2>
      <p className="mb-3 text-xs text-zinc-500">
        Rapport reads your call notes, recordings and contact notes for things that point to a service you could sell later. It updates on its own every time you
        log a call.
      </p>
      {!any && (
        <Card>
          <p className="px-4 py-6 text-center text-sm text-zinc-400">
            Nothing yet. Write a line in your call notes when an owner mentions missed calls, quotes that go cold, answering the same questions, or paperwork, and
            it shows up here.
          </p>
        </Card>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {summaries.map(({ service, people, mentions, topLabels, signals }) => (
          <Card key={service.key} className="flex flex-col">
            <div className="flex items-start justify-between gap-3 px-4 pt-4">
              <div className="min-w-0">
                <div className={`text-sm font-semibold ${ACCENT[service.key] ?? "text-white"}`}>{service.name}</div>
                <div className="mt-0.5 text-xs text-zinc-500">{service.short}</div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums text-white">{people.length}</div>
                <div className="text-[11px] text-zinc-500">
                  {people.length === 1 ? "owner" : "owners"} · {mentions} {mentions === 1 ? "mention" : "mentions"}
                </div>
              </div>
            </div>
            {topLabels.length > 0 && (
              <div className="flex flex-wrap gap-1 px-4 pt-3">
                {topLabels.slice(0, 4).map((l) => (
                  <Badge key={l.label}>
                    {l.label} · {l.count}
                  </Badge>
                ))}
              </div>
            )}
            <ul className="flex-1 space-y-2 px-4 py-3">
              {distinctQuotes(signals).slice(0, 3).map((s, i) => (
                <li key={i} className="text-xs">
                  <p className="text-zinc-300">&ldquo;{s.quote}&rdquo;</p>
                  <p className="mt-0.5 text-zinc-500">
                    {s.contactId ? (
                      <Link href={`/contacts/${s.contactId}`} className="text-zinc-400 hover:text-accent-300">
                        {names.get(s.contactId) ?? "Contact"}
                      </Link>
                    ) : (
                      "Unlinked"
                    )}
                    {" · "}
                    {s.href ? (
                      <Link href={s.href} className="hover:text-accent-300">
                        {KIND_LABEL[s.kind]}
                      </Link>
                    ) : (
                      KIND_LABEL[s.kind]
                    )}
                    {s.at ? ` · ${date(s.at)}` : ""}
                  </p>
                </li>
              ))}
              {!signals.length && <li className="text-xs text-zinc-600">No one has brought this up yet.</li>}
            </ul>
            {people.length > 0 && (
              <form action={createListFromService.bind(null, service.key)} className="border-t border-ink-700 bg-ink-850/40 px-4 py-3">
                <Button size="sm" variant="primary">
                  <Icon name="phone" className="size-3.5" /> Make call list ({people.length})
                </Button>
              </form>
            )}
          </Card>
        ))}
      </div>
    </section>
  );
}

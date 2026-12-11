import { Badge, Card } from "@/components/ui";
import { Icon } from "@/components/icons";
import type { OpportunityIdeas } from "@/lib/config";
import { dateTime } from "@/lib/format";

const KIND = {
  service: { label: "Service", cls: "bg-sky-500/10 text-sky-300 ring-sky-500/30" },
  product: { label: "Product", cls: "bg-amber-500/10 text-amber-300 ring-amber-500/30" },
  build: { label: "Build", cls: "bg-fuchsia-500/10 text-fuchsia-300 ring-fuchsia-500/30" },
} as const;

export const IDEA_KIND_BADGE = KIND;

/** Claude's "what to sell or build next" list, made from every problem heard on calls. */
export function IdeaPanel({ data, ai, running, error, stale }: { data?: OpportunityIdeas; ai: boolean; running: boolean; error?: string; stale: boolean }) {
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Icon name="sparkles" className="size-4 text-accent-300" /> Ideas from your calls
        </span>
      }
    >
      <div className="space-y-3 p-4">
        {!ai && <p className="text-sm text-zinc-400">Add your Anthropic key in Settings and Claude will turn every call into ideas here.</p>}
        {ai && running && <p className="text-xs text-accent-300">Claude is reading your latest calls…</p>}
        {ai && error && !running && <p className="text-xs text-rose-300">Last update failed: {error}</p>}
        {ai && !data?.ideas.length && !running && (
          <p className="text-sm text-zinc-400">
            No ideas yet. Log calls with a few notes on what the owner told you, or upload a recording. Claude reads each one and suggests services, products or
            things you could build.
          </p>
        )}
        {data?.ideas.map((idea, i) => (
          <details key={i} className="group rounded-lg bg-ink-850/60 ring-1 ring-ink-700" open={i < 2}>
            <summary className="flex cursor-pointer list-none items-start justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-sm font-medium text-white">{idea.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <Badge className={KIND[idea.kind].cls}>{KIND[idea.kind].label}</Badge>
                  <Badge>{idea.effort}</Badge>
                  {idea.price && <Badge>{idea.price}</Badge>}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-lg font-semibold tabular-nums text-white">{idea.owners}</div>
                <div className="text-[10px] text-zinc-500">{idea.owners === 1 ? "owner" : "owners"}</div>
              </div>
            </summary>
            <div className="space-y-2 border-t border-ink-700 px-3 py-2.5 text-xs">
              <p className="text-zinc-300">{idea.whatItIs}</p>
              <p className="text-zinc-400">
                <span className="text-zinc-500">Say:</span> &ldquo;{idea.pitch}&rdquo;
              </p>
              {idea.themes.length > 0 && <p className="text-zinc-500">Fixes: {idea.themes.join(", ")}</p>}
            </div>
          </details>
        ))}
        {data && data.ideas.length > 0 && (
          <p className="text-[11px] text-zinc-600">
            Updated {dateTime(new Date(data.at))}
            {stale && !running ? " · new calls since; ideas update once a day, or press Refresh" : ""}
          </p>
        )}
      </div>
    </Card>
  );
}

import Link from "next/link";
import { desc } from "drizzle-orm";
import { db } from "@/db";
import { scorecards } from "@/db/schema";
import { aiConfigured } from "@/lib/ai";
import { outscraperKey } from "@/lib/outscraper";
import { contactPrefill } from "@/lib/scorecard-actions";
import { ScorecardRunner } from "@/components/scorecard-runner";
import { Card, Empty, PageHeader } from "@/components/ui";
import { relative } from "@/lib/format";

export const metadata = { title: "Scorecards" };
export const dynamic = "force-dynamic";

export default async function ScorecardsPage({ searchParams }: PageProps<"/scorecards">) {
  const sp = await searchParams;
  const contactId = Number(Array.isArray(sp.contactId) ? sp.contactId[0] : sp.contactId) || null;
  const [rows, defaults] = await Promise.all([db.select().from(scorecards).orderBy(desc(scorecards.createdAt)).limit(100), contactId ? contactPrefill(contactId) : null]);
  const missing = [!aiConfigured() && "your Anthropic key (Settings)", !outscraperKey() && "your free Outscraper key (Lead Finder page)"].filter(Boolean);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Google + AI visibility scorecard" subtitle="Type a business and Rapport checks its Google profile, website, listings, reviews and AI search standing from public information, then scores it." />
      {missing.length > 0 && <div className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200 ring-1 ring-amber-500/30">Some checks will be skipped until you add {missing.join(" and ")}.</div>}
      <ScorecardRunner defaults={defaults ?? undefined} contactId={contactId} />
      <Card title="Past scorecards">
        {rows.length ? (
          <ul className="divide-y divide-ink-700">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/scorecards/${r.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-ink-800/60">
                  <span>
                    <span className="font-medium text-white">{r.name}</span>
                    <span className="ml-2 text-xs text-zinc-500">
                      {r.trade} · {r.town} · {relative(r.createdAt)}
                    </span>
                  </span>
                  <span className="text-lg font-bold tabular-nums text-white">{r.total ?? "—"}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No scorecards yet">Run one above.</Empty>
        )}
      </Card>
    </div>
  );
}

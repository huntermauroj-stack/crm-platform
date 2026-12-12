import { and, gte, like, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, contacts } from "@/db/schema";
import { Card, Empty, PageHeader } from "@/components/ui";
import { TextCard } from "@/components/text-card";
import { fullName } from "@/lib/format";
import { fillText, hasTag, TEXT_DAILY_GOAL, TEXT_OWNER, TEXT_REFERRAL } from "@/lib/text-defs";

export const metadata = { title: "Texts" };
export const dynamic = "force-dynamic";

export default async function TextsPage() {
  const all = await db.select().from(contacts).where(like(contacts.tags, "%old-network%"));
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const todays = await db
    .select({ n: sql<number>`count(*)` })
    .from(activities)
    .where(and(sql`${activities.subject} = 'Old-network text sent'`, gte(activities.occurredAt, start)));
  const sentToday = todays[0]?.n ?? 0;
  const tierOf = (t: string | null) => (hasTag(t, "tier-a") ? "A" : hasTag(t, "tier-b") ? "B" : "C");
  const open = all
    .filter((c) => !hasTag(c.tags, "texted") && !hasTag(c.tags, "bad-number") && !hasTag(c.tags, "text-skip") && c.status !== "do_not_contact")
    .sort((a, b) => tierOf(a.tags).localeCompare(tierOf(b.tags)) || (hasTag(a.tags, "cj-not-looking") ? 1 : 0) - (hasTag(b.tags, "cj-not-looking") ? 1 : 0) || a.id - b.id);
  const left = Math.max(0, TEXT_DAILY_GOAL - sentToday);
  const queue = open.slice(0, left || 0);
  const texted = all.filter((c) => hasTag(c.tags, "texted")).length;
  const interested = all.filter((c) => hasTag(c.tags, "text-interested")).length;
  const referrals = all.filter((c) => hasTag(c.tags, "text-referral")).length;
  const bad = all.filter((c) => hasTag(c.tags, "bad-number")).length;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Texts: old network"
        subtitle={`Copy each text, send it from your own phone, then tap what happened. Rapport never sends anything. Sent today: ${sentToday} of ${TEXT_DAILY_GOAL}.`}
      />
      <div className="mb-4 flex flex-wrap gap-4 text-xs text-zinc-400">
        <span>{all.length} in network</span><span>{open.length} not yet texted</span><span>{texted} texted</span>
        <span>{interested} interested</span><span>{referrals} know someone</span><span>{bad} wrong numbers</span>
      </div>
      <Card title={left ? `Today's texts (${queue.length})` : "Daily goal reached"}>
        {all.length === 0 ? (
          <Empty title="No old-network contacts yet">Import old-network-import.csv on the Import page first.</Empty>
        ) : queue.length ? (
          <ul className="divide-y divide-ink-700/60">
            {queue.map((c) => {
              const tier = tierOf(c.tags);
              return (
                <TextCard
                  key={c.id}
                  id={c.id}
                  name={fullName(c)}
                  phone={c.phone ?? c.mobile ?? ""}
                  tier={tier}
                  bio={(c.notes ?? "").slice(0, 160)}
                  initial={fillText(tier === "A" ? TEXT_OWNER : TEXT_REFERRAL, c.firstName)}
                />
              );
            })}
          </ul>
        ) : (
          <Empty title={left ? "Everyone has been texted" : "Nice, today's goal is done"} />
        )}
      </Card>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { scorecards } from "@/db/schema";
import type { ScorecardResults } from "@/lib/scorecard-defs";
import { ScorecardView } from "@/components/scorecard-view";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ScorecardPage({ params }: PageProps<"/scorecards/[id]">) {
  const { id } = await params;
  const row = await db.query.scorecards.findFirst({ where: eq(scorecards.id, Number(id)) });
  if (!row) notFound();
  const results = JSON.parse(row.results) as ScorecardResults;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={row.name}
        subtitle={
          <>
            {row.trade} · {row.town}
            {row.website ? ` · ${row.website}` : " · no website"} ·{" "}
            <Link href="/scorecards" className="text-accent-300 hover:underline">
              All scorecards
            </Link>
            {row.contactId && (
              <>
                {" · "}
                <Link href={`/contacts/${row.contactId}`} className="text-accent-300 hover:underline">
                  Contact
                </Link>
              </>
            )}
          </>
        }
      />
      <ScorecardView id={row.id} name={row.name} trade={row.trade} town={row.town} picks={row.picks ?? ""} checks={results.checks} ranAt={results.ran.at} notes={results.ran.notes} />
    </div>
  );
}

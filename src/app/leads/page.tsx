import { db } from "@/db";
import { lists } from "@/db/schema";
import { outscraperKey, usageLast30Days } from "@/lib/outscraper";
import { readConfig } from "@/lib/config";
import { saveOutscraperKey } from "@/lib/lead-finder-actions";
import { Button, Card, Input, PageHeader } from "@/components/ui";
import { LeadFinder } from "@/components/lead-finder";

export const metadata = { title: "Lead Finder" };
export const dynamic = "force-dynamic";

export default async function LeadsPage() {
  const key = outscraperKey();
  const used = usageLast30Days();
  const allLists = await db.select({ id: lists.id, name: lists.name }).from(lists).orderBy(lists.name);
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Lead Finder"
        subtitle={
          key
            ? `Searches Google Maps for trades businesses and checks their websites. ${used} of 500 free businesses used in the last 30 days.`
            : "Find trades businesses on Google Maps, check their websites, and add the good ones to a call list."
        }
      />
      {!key ? (
        <Card title="Connect Outscraper (one time)">
          <div className="space-y-3 p-4 text-sm text-zinc-300">
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                Sign up free at <span className="text-zinc-100">app.outscraper.com</span> (500 businesses free every 30 days, then about $3 per 1,000).
              </li>
              <li>
                Open <span className="text-zinc-100">Profile → API Key</span> and copy the key.
              </li>
              <li>Paste it below. It&apos;s saved only on this computer.</li>
            </ol>
            <form action={saveOutscraperKey} className="flex flex-wrap gap-2">
              <Input name="key" type="password" placeholder="Outscraper API key" className="max-w-md" required />
              <Button type="submit" variant="primary">
                Save key
              </Button>
            </form>
          </div>
        </Card>
      ) : (
        <>
          <LeadFinder lists={allLists} skipCount={readConfig().leadSkipPhones?.length ?? 0} />
          <details className="text-xs text-zinc-500">
            <summary className="cursor-pointer">Change Outscraper API key</summary>
            <form action={saveOutscraperKey} className="mt-2 flex flex-wrap gap-2">
              <Input name="key" type="password" placeholder="New Outscraper API key" className="max-w-md" />
              <Button type="submit">Save</Button>
            </form>
          </details>
        </>
      )}
    </div>
  );
}

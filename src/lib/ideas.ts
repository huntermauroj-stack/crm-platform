import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { IDEA_KINDS, problems } from "@/db/schema";
import { IDEAS_MODEL, aiConfigured, anthropic, fallbackFor } from "./ai";
import { currentOffers, readConfig, writeConfig, type OpportunityIdeas } from "./config";
import { scanCallNotes } from "./problems";

const IdeasOutput = z.object({
  ideas: z
    .array(
      z.object({
        name: z.string().describe("Short name for the offer, 2-6 words"),
        kind: z.enum(IDEA_KINDS),
        pitch: z.string().describe("One sentence the salesperson could say to an owner"),
        whatItIs: z.string().describe("2-3 sentences: what it does and how it would work or be built"),
        themes: z.array(z.string()).describe("Problem themes from the input that this solves, copied exactly"),
        price: z.string().nullable().describe("A rough price idea for local trades, e.g. '$99/mo' or '$500 setup', or null"),
        effort: z.enum(["easy", "medium", "hard"]).describe("How hard it is for a one-person AI/web shop to deliver"),
      }),
    )
    .describe("3 to 8 ideas, best first: most owners helped, easiest to deliver, best fit for the business"),
});

const SYSTEM = `You help a one-person web and AI services business for local trades (plumbers, roofers, HVAC, landscapers and the like) decide what to sell or build next.
You get the problems owners have raised on sales calls, grouped by theme with how many owners raised each. Suggest offers: services to sell, products to package, or things to build. Combine themes when one offer fixes several. Favor ideas that help the most owners and that one person with AI tools could deliver. Skip anything the business already sells (listed in <current_offers>) unless you're proposing a clear add-on.`;

/** Biggest problem id the saved ideas were based on, so we know when new calls came in. */
async function latestProblemId() {
  const [r] = await db.select({ m: sql<number | null>`max(${problems.id})` }).from(problems);
  return r?.m ?? 0;
}

export async function ideasAreStale() {
  const saved = readConfig().opportunityIdeas;
  return (saved?.basedOn ?? 0) < (await latestProblemId());
}

export async function generateIdeas(): Promise<OpportunityIdeas | null> {
  const rows = await db
    .select({ theme: problems.theme, title: problems.title, idea: problems.idea, contactId: problems.contactId })
    .from(problems)
    .where(inArray(problems.status, ["open", "can_solve_now", "pitched"]))
    .limit(1500);
  const basedOn = await latestProblemId();
  if (!rows.length) {
    const empty = { at: Date.now(), basedOn, ideas: [] };
    writeConfig({ opportunityIdeas: empty });
    return empty;
  }
  const byTheme = new Map<string, { owners: Set<number | null>; examples: string[] }>();
  for (const r of rows) {
    const t = byTheme.get(r.theme) ?? { owners: new Set(), examples: [] };
    t.owners.add(r.contactId);
    if (t.examples.length < 4) t.examples.push(r.idea ? `${r.title} (idea: ${r.idea})` : r.title);
    byTheme.set(r.theme, t);
  }
  const input = [...byTheme.entries()]
    .sort((a, b) => b[1].owners.size - a[1].owners.size)
    .slice(0, 120)
    .map(([theme, t]) => `## ${theme} (${t.owners.size} ${t.owners.size === 1 ? "owner" : "owners"})\n${t.examples.map((e) => `- ${e}`).join("\n")}`)
    .join("\n\n");
  const res = await anthropic().beta.messages.parse({
    model: IDEAS_MODEL,
    max_tokens: 16000,
    ...fallbackFor(IDEAS_MODEL),
    system: SYSTEM,
    output_config: { effort: "medium", format: betaZodOutputFormat(IdeasOutput) },
    messages: [{ role: "user", content: `<current_offers>\n${currentOffers() || "(not listed)"}\n</current_offers>\n\n<problems_by_theme>\n${input}\n</problems_by_theme>` }],
  });
  if (res.stop_reason === "refusal") throw new Error("Claude declined to suggest ideas for these problems.");
  if (!res.parsed_output) throw new Error("Couldn't read Claude's ideas.");
  const owners = (themes: string[]) =>
    new Set(rows.filter((r) => r.contactId != null && themes.includes(r.theme)).map((r) => r.contactId)).size;
  const saved: OpportunityIdeas = {
    at: Date.now(),
    basedOn,
    ideas: res.parsed_output.ideas.map((i) => ({ ...i, owners: owners(i.themes) })),
  };
  writeConfig({ opportunityIdeas: saved });
  return saved;
}

const g = globalThis as unknown as { __oppRefresh?: Promise<void> | null };

/** Background idea rebuilds happen at most once a day; the "Refresh ideas" button still runs one right away. */
const IDEAS_EVERY_MS = 24 * 60 * 60 * 1000;

export function ideasDueToday() {
  const at = readConfig().opportunityIdeas?.at ?? 0;
  return Date.now() - at >= IDEAS_EVERY_MS;
}

/** Scan new call notes, then refresh the ideas if anything new came in and the last rebuild is a day old. Runs in the background, one at a time. */
export function queueOpportunityRefresh() {
  if (!aiConfigured() || g.__oppRefresh) return;
  g.__oppRefresh = (async () => {
    try {
      for (let i = 0; i < 20; i++) {
        const r = await scanCallNotes(25);
        if (r.scanned < 25) break;
      }
      if (ideasDueToday() && (await ideasAreStale())) await generateIdeas();
      writeConfig({ opportunityError: undefined });
    } catch (e) {
      console.error("opportunity refresh failed", e);
      writeConfig({ opportunityError: e instanceof Error ? e.message : String(e) });
    } finally {
      g.__oppRefresh = null;
    }
  })();
}

export function opportunityRefreshRunning() {
  return Boolean(g.__oppRefresh);
}

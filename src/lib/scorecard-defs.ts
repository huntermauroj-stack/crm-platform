// Shared (client + server) definitions for the Google + AI visibility scorecard. No server-only imports here.

export type Score = 0 | 1 | 2 | null;
export type CheckResult = { score: Score; note: string; source: string; auto: boolean };
export type ScorecardResults = { checks: Record<string, CheckResult>; ran: { at: number; notes: string[] } };

export type CheckDef = { id: string; label: string; how: string; fix: string };
export type AreaDef = { key: string; name: string; checks: CheckDef[] };

export const AREAS: AreaDef[] = [
  {
    key: "g",
    name: "Google Business Profile",
    checks: [
      { id: "g1", label: "Profile claimed and complete", how: "Category, hours, description, phone and website all filled in", fix: "Claim the profile and fill in every field: main and extra categories, hours, services and a clear description." },
      { id: "g2", label: "Photos and activity", how: "Plenty of real photos on the profile", fix: "Add real job photos and post weekly so Google and AI see an active business." },
      { id: "g3", label: "Services and service area listed", how: "Each service and town named on the profile", fix: "List every service and every town you serve so AI can match you to specific searches." },
    ],
  },
  {
    key: "w",
    name: "Website",
    checks: [
      { id: "w1", label: "Fast, secure, works on a phone", how: "HTTPS, mobile layout, Google PageSpeed score", fix: "Rebuild or refresh the site so it is fast, secure and easy to use on a phone." },
      { id: "w2", label: "Service and town pages", how: "A page per service and town, not one page", fix: "Add a page for each service and each town. AI quotes pages that answer one question clearly." },
      { id: "w3", label: "Call button, quote form and FAQ", how: "Tap-to-call link, contact form, FAQ answers", fix: "Add tap-to-call, a quote form and a plain-English FAQ on every service page." },
    ],
  },
  {
    key: "l",
    name: "Listings",
    checks: [
      { id: "l1", label: "Name, address, phone match everywhere", how: "Google, Bing, Apple, Yelp, Facebook identical", fix: "Make the business name, address and phone identical on every listing." },
      { id: "l2", label: "Bing Places and Apple Business claimed", how: "ChatGPT leans on Bing; Siri on Apple", fix: "Claim Bing Places and Apple Business Connect, which feed ChatGPT and Siri answers." },
      { id: "l3", label: "Trade directories", how: "Angi, Thumbtack, BBB, Nextdoor, Yelp as fits", fix: "Get listed in the trade directories AI cites most for your trade." },
    ],
  },
  {
    key: "r",
    name: "Reviews",
    checks: [
      { id: "r1", label: "25+ reviews at 4.5 stars or better", how: "Google rating and count", fix: "Set up a simple review request after every job to build volume." },
      { id: "r2", label: "A review in the last 30 days", how: "Most recent review date", fix: "Ask every customer for a review so new ones keep arriving monthly." },
      { id: "r3", label: "Owner replies to reviews", how: "Replies on recent reviews", fix: "Reply to every review, using the service and town in your answer." },
    ],
  },
  {
    key: "a",
    name: "Shows up in AI answers",
    checks: [
      { id: "a1", label: "Named when AI searches the web", how: 'Claude web search for "best [trade] in [town]"', fix: "Fix the Google, Bing and website items above first, since AI answers draw from them." },
      { id: "a2", label: "In the top results on Google Maps", how: 'Maps ranking for "best [trade] in [town]"', fix: "Keep the Google profile current, add reviews and add FAQ and service markup to the site." },
      { id: "a3", label: "Named by ChatGPT and Perplexity", how: "Needs a manual check in those apps", fix: "Strengthen mentions on directories and local sites that AI cites." },
    ],
  },
];

export const ALL_CHECKS: (CheckDef & { area: string })[] = AREAS.flatMap((a) => a.checks.map((c) => ({ ...c, area: a.key })));

export const grade = (p: number) => (p >= 85 ? "A" : p >= 70 ? "B" : p >= 50 ? "C" : p >= 30 ? "D" : "F");

export function summarize(checks: Record<string, CheckResult>) {
  const val = (id: string) => checks[id]?.score ?? null;
  const areas = AREAS.map((a) => {
    const scored = a.checks.filter((c) => val(c.id) != null);
    const pts = scored.reduce((s, c) => s + (val(c.id) as number), 0);
    return { ...a, pct: scored.length ? Math.round((pts / (scored.length * 2)) * 100) : null, done: scored.length };
  });
  const scored = ALL_CHECKS.filter((c) => val(c.id) != null);
  const total = scored.length ? Math.round((scored.reduce((s, c) => s + (val(c.id) as number), 0) / (scored.length * 2)) * 100) : null;
  const fixes = ALL_CHECKS.filter((c) => val(c.id) === 0 || val(c.id) === 1)
    .sort((a, b) => (val(a.id) as number) - (val(b.id) as number) || ALL_CHECKS.indexOf(a) - ALL_CHECKS.indexOf(b))
    .slice(0, 3);
  return { areas, total, done: scored.length, fixes };
}

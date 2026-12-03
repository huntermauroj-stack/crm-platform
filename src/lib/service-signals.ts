/**
 * Spots the things owners keep bringing up on calls that point to a service you could sell them later
 * (AI receptionist, lead follow-up, custom GPT, workflow automation). Plain keyword rules, so it works
 * offline and without an API key, and it re-reads everything each time, so new notes show up right away.
 */

export type ServiceKey = "receptionist" | "followup" | "gpt" | "automation";

type Rule = { label: string; re: RegExp };

export type ServiceDef = { key: ServiceKey; name: string; short: string; pitch: string; rules: Rule[] };

const r = (label: string, re: RegExp): Rule => ({ label, re });

export const SERVICES: ServiceDef[] = [
  {
    key: "receptionist",
    name: "AI receptionist",
    short: "Answers every call, books jobs after hours",
    pitch: "you mentioned calls get missed while you're out on jobs. I've got an AI receptionist that answers every call and books the job for you",
    rules: [
      r("missed calls", /\bmiss(?:es|ed|ing)?\s+(?:a\s+lot\s+of\s+|some\s+|the\s+|their\s+|our\s+|my\s+)?(?:phone\s+)?calls?\b|\bmissed\s+calls?\b/i),
      r("can't get to the phone", /\bcan'?t\s+(?:always\s+)?(?:get\s+to|answer|pick\s+up|grab)\s+(?:the\s+|my\s+|his\s+|her\s+)?(?:phone|calls?)\b/i),
      // "Went to voicemail" alone is usually Hunter's own call outcome, so it needs "calls" in front.
      r("voicemail", /\bcalls?\s+(?:all\s+)?(?:go(?:es)?|went|going|get\s+sent)\s+(?:straight\s+)?to\s+voice\s?mail\b|\bvoice\s?mails?\s+(?:pile|stack|full|back\s?up)|\bvoice\s?mail\s+is\s+full\b/i),
      r("after hours", /\bafter[\s-]hours?\b|\b(?:nights?|weekends?)\s+(?:calls?|emergenc)/i),
      r("answering service", /\banswering\s+service\b|\breceptionist\b|\bfront\s+desk\b|\bcall\s+cent(?:er|re)\b/i),
      r("phone rings on the job", /\b(?:on\s+(?:a|the)\s+(?:job|roof|site|ladder)|under\s+a\s+sink|driving)\b.{0,40}\b(?:phone|calls?)\b|\bphone\s+(?:rings|ringing|blows\s+up)\b/i),
      r("someone else answers", /\b(?:wife|husband|spouse|mom|dad|son|daughter)\s+(?:answers|handles|takes|does)\s+(?:the\s+)?(?:phone|calls)\b/i),
    ],
  },
  {
    key: "followup",
    name: "Lead follow-up",
    short: "Texts and emails every lead and quote until they book",
    pitch: "you said some quotes never hear back. I set up automatic follow-up so every lead and estimate gets a text and email until they book",
    rules: [
      // Plain "follow up Tuesday" is Hunter's own to-do, so it needs a sign the owner struggles with it.
      r("follow-up", /\b(?:bad|terrible|awful|behind|not\s+great|struggl\w*|no\s+time)\s+(?:at|on|with)?\s*(?:the\s+)?follow(?:ing)?[\s-]?(?:ups?)?\b|\b(?:no|never|don'?t|doesn'?t|can'?t|didn'?t)\s+(?:really\s+)?(?:do\s+(?:any\s+)?)?follow(?:[\s-]?ups?)?\b|\bfollow[\s-]?up\s+(?:system|process)\b/i),
      r("never hear back", /\b(?:never|don'?t|didn'?t|rarely)\s+(?:hear|heard)\s+back\b|\bghost(?:s|ed|ing)?\b/i),
      r("quotes go cold", /\b(?:quotes?|estimates?|bids?|proposals?)\b.{0,40}\b(?:go(?:es)?|went|going)\s+(?:cold|nowhere|dead)|\b(?:quotes?|estimates?|bids?)\b.{0,30}\b(?:never|don'?t)\s+(?:close|book|sign|convert)/i),
      r("leads slip through", /\b(?:leads?|customers?|jobs?)\s+(?:slip|fall|falls|slipping|falling)\s+through\b|\blos(?:e|t|ing)\s+(?:leads?|jobs?)\b/i),
      r("forgets to call back", /\bforg(?:et|ot|ets)\s+to\s+(?:call|text|email|get\s+back|follow)/i),
      r("calling people back", /\b(?:call|text|get)(?:ing)?\s+(?:people|customers?|leads?|them|folks)\s+back\b|\bget\s+back\s+to\s+(?:people|customers?|leads?|everyone)\b|\bslow\s+to\s+(?:respond|reply|call)/i),
      r("reviews and no-shows", /\b(?:ask(?:ing)?|get(?:ting)?|more)\s+(?:for\s+)?(?:google\s+)?reviews?\b|\breview\s+requests?\b|\bno[\s-]shows?\b|\bappointment\s+reminders?\b/i),
    ],
  },
  {
    key: "gpt",
    name: "Custom GPT",
    short: "An AI assistant trained on their pricing, jobs and know-how",
    pitch: "you mentioned answering the same questions and training new guys. I can build a custom GPT that knows your pricing and how you do things",
    rules: [
      r("same questions", /\bsame\s+questions?\b|\banswer(?:ing)?\s+(?:a\s+lot\s+of\s+|all\s+the\s+)?(?:customer\s+)?questions\b|\bquestions\s+all\s+day\b/i),
      r("training new hires", /\b(?:train|training|trained|onboard|onboarding)\s+(?:the\s+|new\s+|my\s+|our\s+)*(?:guys|techs?|crews?|employees|hires|people|helpers?|staff)\b/i),
      r("pricing lookups", /\b(?:pric(?:e|ing))\s+(?:sheet|book|list|guide)s?\b|\blook(?:ing)?\s+(?:stuff|things|it|prices?|parts?)\s+up\b/i),
      r("manuals and know-how", /\bmanuals\b|\bSOPs?\b|\bcode\s+book\b|\bprocedures\b|\bin\s+(?:my|his|her)\s+head\b/i),
      r("writing quotes and posts", /\bwrit(?:e|ing)\s+(?:up\s+)?(?:quotes?|estimates?|proposals?|descriptions?|posts?|emails?|ads?)\b|\b(?:social\s+media|facebook|instagram)\s+posts?\b/i),
      r("already uses ChatGPT", /\bchat\s?gpt\b|\bGPT\b|\bAI\s+(?:tool|assistant|chat\s?bot)\b|\bchat\s?bot\b/i),
    ],
  },
  {
    key: "automation",
    name: "Workflow automation",
    short: "Cuts the paperwork: invoices, scheduling, data entry",
    pitch: "you said the paperwork eats your nights. I can automate the invoicing and scheduling so it happens on its own",
    rules: [
      r("paperwork", /\bpaperwork\b|\badmin(?:istrative)?\s+(?:work|stuff|time)\b|\bthe\s+books\b|\bbookkeeping\b/i),
      r("data entry", /\bdata\s+entry\b|\b(?:double|re)[\s-]?(?:enter|entry|typ(?:e|ing))\b|\bcopy(?:ing)?\b.{0,25}\b(?:into|between|over\s+to)\b|\bby\s+hand\b|\bmanually\b/i),
      r("spreadsheets", /\bspread\s?sheets?\b|\bexcel\b|\bgoogle\s+sheets?\b|\bpen\s+and\s+paper\b|\bnotebook\b|\bwhite\s?board\b/i),
      r("invoicing", /\binvoic(?:e|es|ed|ing)\b|\bbilling\b|\bpayroll\b|\bchasing\s+(?:payments?|money|checks?)\b|\bget(?:ting)?\s+paid\b/i),
      r("scheduling", /\bscheduling\b(?!\s+(?:a|the)\s+(?:call|demo|meeting|callback))|\bschedule\s+(?:is\s+)?(?:a\s+)?(?:mess|nightmare|headache)\b|\bdispatch(?:ing)?\b|\bdouble[\s-]booked\b|\broute\s+planning\b/i),
      r("job software", /\b(?:quickbooks|jobber|housecall(?:\s?pro)?|service\s?titan|fieldedge|workiz|zapier|n8n)\b/i),
      r("late nights in the office", /\b(?:late|at\s+night|nights|weekends?|sunday)\b.{0,40}\b(?:office|computer|desk|laptop|paperwork|books)\b/i),
    ],
  },
];

export const SERVICE_BY_KEY = Object.fromEntries(SERVICES.map((s) => [s.key, s])) as Record<ServiceKey, ServiceDef>;

/** A recording transcript has both voices, so only count a sentence there when the owner is talking about themselves. */
const FIRST_PERSON = /\b(?:i|i'm|i've|i'd|we|we're|we've|my|our|us|me)\b/i;
/** Hunter pitching ("are you missing calls?") shouldn't count as the owner raising it. */
const PITCH_VOICE = /\b(?:you|your|you're)\b/i;

export type SourceKind = "notes" | "transcript" | "problem" | "contact";

export type SignalSource = {
  kind: SourceKind;
  contactId: number | null;
  text: string | null;
  at: Date | null;
  /** Link target for the quote, e.g. a recording page. */
  href?: string;
};

export type Signal = {
  service: ServiceKey;
  label: string;
  quote: string;
  contactId: number | null;
  kind: SourceKind;
  at: Date | null;
  href?: string;
};

function sentences(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
}

function clip(s: string, max = 180) {
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…";
}

/** Every service signal in one piece of text. At most one hit per service per rule, so a long transcript can't flood the counts. */
export function detect(src: SignalSource): Signal[] {
  if (!src.text) return [];
  const out: Signal[] = [];
  const seen = new Set<string>();
  for (const sentence of sentences(src.text)) {
    if (src.kind === "transcript" && (!FIRST_PERSON.test(sentence) || (PITCH_VOICE.test(sentence) && !/\b(?:i|we|my|our)\b/i.test(sentence)))) continue;
    for (const svc of SERVICES) {
      for (const rule of svc.rules) {
        const k = `${svc.key}|${rule.label}`;
        if (seen.has(k) || !rule.re.test(sentence)) continue;
        seen.add(k);
        out.push({ service: svc.key, label: rule.label, quote: clip(sentence), contactId: src.contactId, kind: src.kind, at: src.at, href: src.href });
      }
    }
  }
  return out;
}

export type ServiceSummary = {
  service: ServiceDef;
  /** Distinct contacts who raised it. */
  people: number[];
  mentions: number;
  /** Most common reasons, most frequent first. */
  topLabels: { label: string; count: number }[];
  /** Newest evidence first. */
  signals: Signal[];
};

export function summarize(signals: Signal[]): ServiceSummary[] {
  return SERVICES.map((service) => {
    const mine = signals.filter((s) => s.service === service.key);
    const counts = new Map<string, number>();
    for (const s of mine) counts.set(s.label, (counts.get(s.label) ?? 0) + 1);
    return {
      service,
      people: [...new Set(mine.map((s) => s.contactId).filter((x): x is number => x != null))],
      mentions: mine.length,
      topLabels: [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
      signals: [...mine].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0)),
    };
  }).sort((a, b) => b.people.length - a.people.length || b.mentions - a.mentions);
}

/** Per contact: which services they've given you a reason to pitch, strongest first. */
export function byContact(signals: Signal[]): Map<number, { service: ServiceKey; labels: string[]; quote: string }[]> {
  const map = new Map<number, Map<ServiceKey, { labels: Set<string>; quote: string }>>();
  for (const s of signals) {
    if (s.contactId == null) continue;
    const per = map.get(s.contactId) ?? new Map();
    const e = per.get(s.service) ?? { labels: new Set<string>(), quote: s.quote };
    e.labels.add(s.label);
    per.set(s.service, e);
    map.set(s.contactId, per);
  }
  return new Map(
    [...map.entries()].map(([id, per]) => [
      id,
      [...per.entries()].map(([service, e]) => ({ service, labels: [...e.labels], quote: e.quote })).sort((a, b) => b.labels.length - a.labels.length),
    ]),
  );
}

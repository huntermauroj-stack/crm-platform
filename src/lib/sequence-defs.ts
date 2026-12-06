export type SequenceStep = { days: number; subject: string; body: string };

export function parseSteps(raw: unknown): SequenceStep[] {
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .map((s: Record<string, unknown>) => ({
      days: Math.max(0, Math.min(365, Math.round(Number(s?.days) || 0))),
      subject: typeof s?.subject === "string" ? s.subject.trim() : "",
      body: typeof s?.body === "string" ? s.body.trim() : "",
    }))
    .filter((s) => s.body);
}

/** Follow-ups for the pre-launch "mind if I send it?" emails. Short and casual, per Hunter's email rules. */
export const STARTER_SEQUENCE: { name: string; steps: SequenceStep[] } = {
  name: "Preview follow-up (no reply)",
  steps: [
    {
      days: 3,
      subject: "",
      body: "Hi {first},\n\nJust floating this back up. Happy to send over the free preview I made for {company} if you want to take a look.\n\nBest,\nHunter",
    },
    {
      days: 5,
      subject: "",
      body: "Hi {first},\n\nLast note from me. If a website isn't on your list right now, no worries at all. If it is, just reply \"send it\" and I'll pass the link along.\n\nBest,\nHunter",
    },
  ],
};

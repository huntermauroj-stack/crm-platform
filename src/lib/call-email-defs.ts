import type { CallOutcome } from "@/db/schema";

/** Hunter's public "Website Preview" booking page. */
export const BOOKING_LINK = "https://calendar.app.google/tq1bDkohrsUxAwLQ6";

const SIGN_OFF = "Best,\nHunter Mauro\nMauro Web & AI · (704) 999-2668";

export type DraftInput = {
  first: string;
  company: string;
  preview: string;
  issue: string;
  outcome: CallOutcome | null;
};

export type Draft = { subject: string; body: string; note?: string };

/**
 * The email that goes with a call, picked by how the call went. Short and casual, per Hunter's email rules:
 * no pricing; the preview link only goes out once they've talked to him (otherwise ask first).
 */
export function callDraft({ first, company, preview, issue, outcome }: DraftInput): Draft {
  const hi = `Hi ${first},`;
  const what = preview
    ? `a free preview website for ${company} from your Google reviews`
    : issue
      ? `a few quick ideas to fix ${company}'s website (I noticed: ${issue})`
      : `a free preview website for ${company}`;
  const subject = preview ? `Free website preview for ${company}` : `Quick idea for ${company}`;

  switch (outcome) {
    case "connected":
      return {
        subject,
        body: preview
          ? `${hi}\n\nGreat talking with you just now. Here's the preview I put together for ${company}:\n${preview}\n\nTake a look when you get a minute and let me know what you'd change. Happy to walk through it together too.\n\n${SIGN_OFF}`
          : `${hi}\n\nGreat talking with you just now. As promised, I'll put together ${what} and send it over.\n\nIf it's easier to go through it live, you can grab a time here: ${BOOKING_LINK}\n\n${SIGN_OFF}`,
      };
    case "meeting_booked":
      return {
        subject: `Looking forward to it, ${first === "there" ? company : first}`,
        body: `${hi}\n\nThanks for making time. Looking forward to walking you through it.${preview ? `\n\nIf you want a sneak peek before then, here's the preview:\n${preview}` : ""}\n\nIf anything comes up, you can move the time here: ${BOOKING_LINK}\n\n${SIGN_OFF}`,
      };
    case "call_back":
      return {
        subject,
        body: `${hi}\n\nSounds like now wasn't a good time, no worries. I'll try you again soon.${preview ? `\n\nIn the meantime, here's the preview I made for ${company}:\n${preview}` : ""}\n\nOr if it's easier, pick a time that works for you: ${BOOKING_LINK}\n\n${SIGN_OFF}`,
      };
    case "voicemail":
    case "no_answer":
    case "gatekeeper":
    case null:
      return {
        subject,
        body: `${hi}\n\nI'm Hunter, a local business owner in Charlotte.${outcome === "voicemail" ? " Just left you a quick voicemail." : outcome ? " Tried giving you a call just now." : ""} I put together ${what}.\n\nMind if I send ${preview ? "you the link" : "them over"}?\n\n${SIGN_OFF}`,
      };
    case "not_interested":
      return { subject, body: "", note: "They said no, so there's no email by default. Write one here if you still want to." };
    case "wrong_number":
      return { subject, body: "", note: "Wrong number, so there's no email by default." };
  }
}

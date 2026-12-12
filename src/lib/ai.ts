import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { anthropicApiKey, writeConfig } from "./config";

/**
 * One model per AI job, the lightest that does the job well (Opus is not needed anywhere in Rapport).
 * Each can be overridden with an environment variable; ANALYSIS_MODEL still overrides all of them at once.
 */
const override = process.env.ANALYSIS_MODEL;
/** Recorded call analysis: problems, follow-up email, next steps. Needs judgment and good writing. */
export const CALL_MODEL = process.env.CALL_MODEL ?? override ?? "claude-sonnet-5-5";
/** Opportunity ideas from all the problems owners raised. Runs at most once a day. */
export const IDEAS_MODEL = process.env.IDEAS_MODEL ?? override ?? "claude-sonnet-5-5";
/** Reading short typed call notes for problems: simple extraction, runs on every note. */
export const NOTES_MODEL = process.env.NOTES_MODEL ?? override ?? "claude-haiku-5-5";
/** Re-checking open problems against current offers: simple yes/partly/no sorting. */
export const RECHECK_MODEL = process.env.RECHECK_MODEL ?? override ?? "claude-haiku-5-5";
/** Website / 3D builds when GPT Astra (Codex on this PC) can't run. */
export const BUILD_FALLBACK_MODEL = process.env.BUILD_FALLBACK_MODEL ?? "claude-sonnet-5-5";
/** Kept for older imports and the Settings page; the main model a key is checked against. */
export const ANALYSIS_MODEL = CALL_MODEL;

/** Which model each job uses, for the Settings page. */
export const AI_JOBS: { job: string; model: string }[] = [
  { job: "Recorded call analysis", model: CALL_MODEL },
  { job: "Opportunity ideas (once a day)", model: IDEAS_MODEL },
  { job: "Call note scan", model: NOTES_MODEL },
  { job: "Problem re-check", model: RECHECK_MODEL },
  { job: "Website / 3D builds", model: `gpt-6.3-astra via Codex on this PC (ChatGPT plan), else ${BUILD_FALLBACK_MODEL}` },
];

/** Server-side refusal fallback only exists for Sonnet/Opus/Fable models, not Haiku. */
export function fallbackFor(model: string) {
  return /haiku/i.test(model) ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
}

export function aiConfigured() {
  return Boolean(anthropicApiKey() || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function anthropic() {
  const key = anthropicApiKey();
  // This SDK sends any key as a bearer token, so every key type (sk-ant-api, sk-ant-usr, sk-ant-oat) works the same way.
  return key ? new Anthropic({ apiKey: key }) : new Anthropic();
}

export type KeyCheck = { ok: true } | { ok: false; error: string };

/** Makes one cheap call with the saved key and remembers whether it worked, for the Settings page. */
export async function checkAnthropicKey(): Promise<KeyCheck> {
  if (!anthropicApiKey()) return { ok: false, error: "No key saved." };
  try {
    await anthropic().models.retrieve(ANALYSIS_MODEL);
    writeConfig({ anthropicKeyStatus: { at: Date.now(), ok: true } });
    return { ok: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    writeConfig({ anthropicKeyStatus: { at: Date.now(), ok: false, error } });
    return { ok: false, error };
  }
}

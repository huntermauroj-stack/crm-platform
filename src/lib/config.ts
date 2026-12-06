import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/db";

export type GoogleTokens = { accessToken: string; refreshToken: string; expiresAt: number; email?: string; scope?: string };

export type OpportunityIdea = {
  name: string;
  kind: "service" | "product" | "build";
  pitch: string;
  whatItIs: string;
  themes: string[];
  price: string | null;
  effort: "easy" | "medium" | "hard";
  owners: number;
};
export type OpportunityIdeas = { at: number; basedOn: number; ideas: OpportunityIdea[] };

type AppConfig = {
  anthropicApiKey?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  google?: GoogleTokens;
  /** In-flight sign-in: PKCE verifier and redirect URI, keyed by the state value. */
  googlePending?: { state: string; verifier: string; redirectUri: string; createdAt: number };
  googleLastSync?: { at: number; emails: number; meetings: number; error?: string };
  emailTemplatesSeeded?: boolean;
  /** Most emails Rapport will send through Gmail in one day (bulk sends stop there). */
  emailDailyLimit?: number;
  outscraperApiKey?: string;
  /** Businesses pulled from Outscraper, for the 30-day free-tier counter. */
  outscraperUsage?: { at: number; count: number }[];
  /** Phone numbers (last 10 digits) Lead Finder always skips: leads you already have outside Rapport. */
  leadSkipPhones?: string[];
  /** Daily dial target shown on the dashboard. */
  callGoal?: number;
  /** The services you currently sell, one per line. Used to judge which problems you can solve today. */
  offers?: string;
  /** Claude's latest "what to sell or build" ideas from all call problems. */
  opportunityIdeas?: OpportunityIdeas;
  /** Last background Opportunities error, shown on the page. */
  opportunityError?: string;
  /** Rapport OS: stop every agent and automation at once (shared with Automations). */
  automationsPaused?: boolean;
  /** Rapport OS: departments that are paused (shared with Automations). */
  automationPausedDepartments?: string[];
  /** n8n webhook that serves agent activity and approvals, and receives decisions and pause state. */
  agentFeedUrl?: string;
  /** Shared secret sent as the X-Rapport-Token header. */
  agentFeedToken?: string;
  agentFeedLastSync?: { at: number; activity: number; approvals: number; error?: string };
  /** Claude link: the scheduled task's API fire URL (https://api.anthropic.com/v1/claude_code/routines/trig_.../fire). */
  claudeFireUrl?: string;
  /** Claude link: the task's bearer token (sk-ant-oat01-...). Stays on this PC. */
  claudeFireToken?: string;
  claudeLastCheck?: { at: number; ok: boolean; error?: string };
  /** Result of the last key check on save. */
  anthropicKeyStatus?: { at: number; ok: boolean; error?: string };
  /** Your details on contracts, remembered from the last one you saved. */
  contractProvider?: { providerName?: string; providerAddress?: string; providerSigner?: string };
};

const file = () => path.join(DATA_DIR, "config.json");

export function readConfig(): AppConfig {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf8")) as AppConfig;
  } catch {
    return {};
  }
}

export function writeConfig(patch: Partial<AppConfig>) {
  const next = { ...readConfig(), ...patch };
  fs.writeFileSync(file(), JSON.stringify(next, null, 2), { mode: 0o600 });
}

/** API key saved in Settings wins over the ANTHROPIC_API_KEY environment variable. */
export function anthropicApiKey(): string | undefined {
  // Pasted keys sometimes carry quotes or spaces.
  const saved = readConfig().anthropicApiKey?.replace(/^["'\s]+|["'\s]+$/g, "");
  return saved || process.env.ANTHROPIC_API_KEY || undefined;
}

export function currentOffers(): string {
  return readConfig().offers?.trim() ?? "";
}

import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/db";

export type GoogleTokens = { accessToken: string; refreshToken: string; expiresAt: number; email?: string; scope?: string };
export type GoogleSyncPart = "Gmail" | "Calendar" | "Forms" | "Labels";
export type GoogleSyncProgress = {
  startedAt: number;
  days: number;
  added: number;
  index?: number;
  pageToken?: string;
  done?: boolean;
};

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
  googleLastSync?: {
    at: number;
    emails: number;
    meetings: number;
    error?: string;
    parts?: Partial<Record<GoogleSyncPart, GoogleSyncProgress>>;
  };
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
  /** Where website/3D builds are saved. Default: <home>\\Claude builds. */
  buildsRoot?: string;
  /** Last check of the Codex CLI (GPT Astra) sign-in. */
  astraStatus?: { ok: boolean; detail: string; at: number };
};

const file = () => path.join(DATA_DIR, "config.json");

function parse(f: string): AppConfig | null {
  try {
    const v = JSON.parse(fs.readFileSync(f, "utf8"));
    return v && typeof v === "object" ? (v as AppConfig) : null;
  } catch {
    return null;
  }
}

/** Reads settings. If config.json is missing or half-written, falls back to the last good copy (config.json.bak). */
export function readConfig(): AppConfig {
  return parse(file()) ?? parse(`${file()}.bak`) ?? {};
}

/**
 * Saves settings without ever losing them: keeps the last good file as config.json.bak and writes the new one
 * atomically (temp file + rename), so a read during a write can't see a half-written file and wipe everything.
 */
export function writeConfig(patch: Partial<AppConfig>) {
  writeConfigFile({ ...readConfig(), ...patch });
}

export function writeConfigFile(next: object) {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (parse(f)) fs.copyFileSync(f, `${f}.bak`);
  const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
  try {
    fs.renameSync(tmp, f);
  } catch {
    // Windows can refuse the swap while another process has the file open; fall back to a plain copy.
    fs.copyFileSync(tmp, f);
    fs.rmSync(tmp, { force: true });
  }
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

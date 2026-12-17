import "server-only";
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { builds, type Build } from "@/db/schema";
import { readConfig, writeConfig } from "./config";
import { aiConfigured, anthropic, BUILD_FALLBACK_MODEL } from "./ai";
import { logActivity } from "./agent-feed";

/**
 * Website and 3D builds.
 *
 * Astra first: Rapport runs GPT Astra 6.3 through the Codex CLI on this PC, signed in with Hunter's ChatGPT plan
 * (never an API key, so there is no per-call bill). If Codex is missing, not signed in with ChatGPT, or the run fails,
 * the same brief goes to Claude (Sonnet), which writes a single index.html into the same folder.
 */
export const ASTRA_MODEL = process.env.ASTRA_MODEL ?? "gpt-6.3-astra";
const RUN_LIMIT_MS = 45 * 60_000;
const LOG_KEEP = 6000;
const isWin = process.platform === "win32";

/** Where builds go. Same folder the Claude threads already use on this PC. */
export function buildsRoot(): string {
  return readConfig().buildsRoot || path.join(os.homedir(), "Claude builds");
}

export function slugify(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "build"
  );
}

/** Reserve a folder before the build is queued, adding -2, -3… on collisions. */
export function newBuildFolder(title: string): string {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const root = buildsRoot();
  fs.mkdirSync(root, { recursive: true });
  const base = path.join(root, `${day}-${slugify(title)}`);
  for (let i = 1; ; i++) {
    const folder = i === 1 ? base : `${base}-${i}`;
    try {
      fs.mkdirSync(folder);
      return folder;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
}

/* ---------- Codex (Astra) ---------- */

/** Environment for Codex: never pass an OpenAI key (ChatGPT login only), and drop Rapport's own Electron flags. */
function codexEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

/** The codex command. On Windows npm installs a codex.cmd shim; look in the usual npm folder too, in case PATH misses it. */
function codexCommand(): string {
  if (isWin && process.env.APPDATA) {
    const shim = path.join(process.env.APPDATA, "npm", "codex.cmd");
    if (fs.existsSync(shim)) return shim;
  }
  return "codex";
}

/** Quotes one argument for cmd.exe (only needed on Windows, where .cmd shims must run through the shell). */
function q(arg: string) {
  if (!isWin) return arg;
  return /[\s"&|<>^()]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg;
}

function runCodex(args: string[], opts: { cwd?: string; input?: string; timeoutMs: number; onOutput?: (chunk: string) => void; onSpawn?: (pid: number) => void }) {
  return new Promise<{ code: number | null; out: string; notFound: boolean; timedOut: boolean }>((resolve) => {
    const cmd = codexCommand();
    const child = isWin
      ? spawn(q(cmd), args.map(q), { cwd: opts.cwd, env: codexEnv(), shell: true, windowsHide: true })
      : spawn(cmd, args, { cwd: opts.cwd, env: codexEnv() });
    let out = "";
    let timedOut = false;
    let notFound = false;
    const add = (d: Buffer) => {
      const s = d.toString("utf8");
      out = (out + s).slice(-LOG_KEEP * 4);
      opts.onOutput?.(s);
    };
    child.stdout?.on("data", add);
    child.stderr?.on("data", add);
    if (child.pid) opts.onSpawn?.(child.pid);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, opts.timeoutMs);
    child.on("error", (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") notFound = true;
      out += `\n${e.message}`;
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      // cmd.exe reports a missing command as exit code 9009 / "is not recognized".
      if (code === 9009 || /is not recognized as an internal or external command|command not found/i.test(out)) notFound = true;
      resolve({ code, out, notFound, timedOut });
    });
    if (opts.input != null) {
      child.stdin?.end(Buffer.from(opts.input, "utf8"));
    } else child.stdin?.end();
  });
}

function killTree(pid?: number) {
  if (!pid) return;
  if (isWin) execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => {});
  else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
  }
}

export type AstraStatus = { ok: boolean; detail: string; at: number };

/** Is Codex installed and signed in with ChatGPT? Never accepts an API-key login. */
export async function checkAstra(): Promise<AstraStatus> {
  const r = await runCodex(["login", "status"], { timeoutMs: 30_000 });
  const text = r.out.trim();
  let status: AstraStatus;
  if (r.notFound) status = { ok: false, detail: "Codex isn't installed on this PC (or isn't on PATH).", at: Date.now() };
  else if (/chatgpt/i.test(text) && /logged in/i.test(text) && !/not logged in/i.test(text)) status = { ok: true, detail: text.split("\n").pop() ?? text, at: Date.now() };
  else if (/api key/i.test(text)) status = { ok: false, detail: "Codex is signed in with an API key. Rapport only uses your ChatGPT sign-in: run `codex logout` then `codex login`.", at: Date.now() };
  else status = { ok: false, detail: text ? `Codex isn't signed in with ChatGPT: ${text.slice(0, 200)}` : "Codex isn't signed in. Run `codex login`.", at: Date.now() };
  writeConfig({ astraStatus: status });
  return status;
}

/* ---------- The job queue ---------- */

type BuildRun = { cancelled: boolean; stop?: () => void; worker?: Promise<void> };
const g = globalThis as unknown as { __buildQueue?: Promise<void>; __buildRuns?: Map<number, BuildRun> };
const runs = (g.__buildRuns ??= new Map<number, BuildRun>());

async function setBuild(id: number, patch: Partial<typeof builds.$inferInsert>) {
  await db.update(builds).set(patch).where(eq(builds.id, id));
}

/** Builds run one at a time in the background, like recordings. */
export function enqueueBuild(id: number) {
  const run: BuildRun = { cancelled: false };
  runs.set(id, run);
  const prev = g.__buildQueue ?? Promise.resolve();
  g.__buildQueue = prev.then(async () => {
    if (!run.cancelled && runs.get(id) === run) {
      run.worker = runBuild(id, run).catch((e) => console.error("build job failed", e));
      await run.worker;
    }
    // A cancelled queue entry may already have been replaced by its retry.
    if (runs.get(id) === run) runs.delete(id);
  });
}

export function waitForBuildStop(id: number) {
  const run = runs.get(id);
  return run?.cancelled ? run.worker : undefined;
}

/** After a restart, builds that were queued or mid-run start again (a half-done run starts over). */
let resumed = false;
export async function resumeBuilds() {
  if (resumed) return;
  resumed = true;
  const open = await db.select({ id: builds.id }).from(builds).where(inArray(builds.status, ["queued", "running"])).orderBy(builds.id);
  for (const b of open) {
    await setBuild(b.id, { status: "queued", progress: "Restarting after Rapport was closed…" });
    enqueueBuild(b.id);
  }
}

export async function cancelBuild(id: number) {
  const run = runs.get(id);
  if (run) {
    run.cancelled = true;
    run.stop?.();
  }
  await db.update(builds).set({ status: "cancelled", progress: null, finishedAt: new Date() })
    .where(and(eq(builds.id, id), inArray(builds.status, ["queued", "running"])));
}

export async function recentBuilds(limit = 50): Promise<Build[]> {
  return db.select().from(builds).orderBy(desc(builds.createdAt), desc(builds.id)).limit(limit);
}

/** Rules every brief gets, whichever model builds it. */
const HOUSE_RULES = `
House rules (Mauro Web & AI):
- Build only inside this folder. Main page is index.html; keep it self-contained (inline CSS/JS) except web fonts and well-known CDNs. Put any images you make in this folder.
- Never invent facts: no fake reviews, stats, years in business, licenses or client names. Use only facts in the brief; leave honest placeholders otherwise.
- Phone numbers are tap-to-call links. Mobile first, no sideways scroll at 360px, 44px tap targets, good contrast, alt text, prefers-reduced-motion respected.
- One signature interactive or 3D element tied to the business, hand-built and light. Three type roles, one accent color, few sections that each do one job.
- Do not publish or deploy anything. Do not use git.
- When done, reply with a short summary: files made, what the signature element does, and anything the owner must supply.`;

/** What the builder is told. A revision edits the finished site in place instead of starting over. */
function promptFor(b: Build) {
  if (!b.revisionOf) return b.brief.trim();
  return `This folder already holds a finished website (index.html and any other files). Do NOT rebuild it from scratch.
Edit the existing files in place and make ONLY the changes in the revision brief below. Keep the design, copy, images and everything else exactly as they are, and keep the site working on mobile.

REVISION BRIEF:
${b.brief.trim()}`;
}

async function runBuild(id: number, run: BuildRun) {
  const [b] = await db.select().from(builds).where(eq(builds.id, id));
  if (!b || b.status === "cancelled" || run.cancelled) return;
  fs.mkdirSync(b.folder, { recursive: true });
  fs.writeFileSync(path.join(b.folder, b.revisionOf ? `revision-${b.id}.txt` : "brief.txt"), b.brief, "utf8");
  await setBuild(id, { status: "running", startedAt: new Date(), error: null, progress: "Starting…", log: null, result: null });
  await logActivity({ department: "Delivery", job: "Builder", text: `Started ${b.revisionOf ? "revision" : "build"}: ${b.title}`, result: "Running", status: "info", link: `/builds#b${id}` });
  if (run.cancelled) return;

  let fallbackReason: string | null = null;
  if (b.prefer === "claude") fallbackReason = "You picked Claude for this build.";
  else {
    const st = await checkAstra();
    if (run.cancelled) return;
    if (!st.ok) fallbackReason = st.detail;
    else {
      const r = await buildWithAstra(b, run);
      if (run.cancelled) return;
      if (r.ok) return finish(b, "astra", r.result, null);
      fallbackReason = r.error;
    }
  }
  if (!aiConfigured()) {
    await setBuild(id, { status: "failed", progress: null, error: b.prefer === "claude" ? "There's no Anthropic key for Claude. Add one in Settings." : `Astra couldn't run (${fallbackReason}) and there's no Anthropic key for the Claude fallback.`, fallbackReason, finishedAt: new Date() });
    await logActivity({ department: "Delivery", job: "Builder", text: `Build failed: ${b.title}`, result: "Failed", status: "problem", link: `/builds#b${id}` });
    return;
  }
  await setBuild(id, { progress: `Astra not used (${fallbackReason}). Claude is building instead…`, fallbackReason });
  if (run.cancelled) return;
  try {
    const result = await buildWithClaude(b, run);
    if (run.cancelled) return;
    await finish(b, "claude", result, fallbackReason);
  } catch (e) {
    if (run.cancelled) return;
    const error = e instanceof Error ? e.message : String(e);
    await setBuild(id, { status: "failed", progress: null, error, finishedAt: new Date() });
    await logActivity({ department: "Delivery", job: "Builder", text: `Build failed: ${b.title}`, result: "Failed", status: "problem", link: `/builds#b${id}` });
  }
}

async function finish(b: Build, engine: "astra" | "claude", result: string, fallbackReason: string | null) {
  await setBuild(b.id, { status: "done", engine, result: result.slice(0, 20_000), progress: null, fallbackReason, finishedAt: new Date() });
  await logActivity({
    department: "Delivery",
    job: engine === "astra" ? "Builder (Astra)" : "Builder (Claude)",
    text: b.revisionOf ? `Revised ${b.title}. Ready for review.` : `Built ${b.title}. Ready for review.`,
    result: "Done",
    status: "done",
    link: `/builds#b${b.id}`,
  });
}

async function buildWithAstra(b: Build, run: BuildRun): Promise<{ ok: true; result: string } | { ok: false; error: string }> {
  const resultFile = path.join(b.folder, "result.txt");
  let tail = "";
  let lastWrite = 0;
  const started = Date.now();
  const r = await runCodex(
    ["exec", "-m", ASTRA_MODEL, "-c", `model_reasoning_effort=${b.effort}`, "--approve-for-me", "--skip-git-repo-check", "-C", b.folder, "-o", resultFile, "-"],
    {
      cwd: b.folder,
      input: `${promptFor(b)}\n${HOUSE_RULES}`,
      timeoutMs: RUN_LIMIT_MS,
      onSpawn: (pid) => { run.stop = () => killTree(pid); },
      onOutput: (s) => {
        if (run.cancelled) return;
        tail = (tail + s).slice(-LOG_KEEP);
        if (Date.now() - lastWrite > 4000) {
          lastWrite = Date.now();
          const mins = Math.round((Date.now() - started) / 60_000);
          void setBuild(b.id, { progress: `Astra is building… ${mins} min`, log: tail });
        }
      },
    },
  );
  run.stop = undefined;
  await setBuild(b.id, { log: (tail || r.out).slice(-LOG_KEEP) });
  if (r.notFound) return { ok: false, error: "Codex isn't installed on this PC." };
  if (r.timedOut) return { ok: false, error: `Astra ran longer than ${RUN_LIMIT_MS / 60_000} minutes and was stopped.` };
  const result = fs.existsSync(resultFile) ? fs.readFileSync(resultFile, "utf8").trim() : "";
  if (r.code !== 0) {
    const why = /usage limit|rate limit|quota/i.test(r.out)
      ? "Astra hit the ChatGPT plan's usage limit."
      : /subscription|plan.*(expired|inactive)|upgrade/i.test(r.out)
        ? "The ChatGPT plan looks inactive."
        : `Codex stopped with code ${r.code}.`;
    return { ok: false, error: why };
  }
  if (!fs.readdirSync(b.folder).some((f) => f.endsWith(".html"))) return { ok: false, error: "Astra finished without making an HTML page." };
  return { ok: true, result: result || "Astra finished. No summary was written." };
}

async function buildWithClaude(b: Build, run: BuildRun): Promise<string> {
  const system = `You are a senior web designer and front-end developer building a one-page website for a small business. Output ONLY the complete index.html document, starting with <!DOCTYPE html>. No commentary before or after.\n${HOUSE_RULES.replace("- When done, reply with a short summary: files made, what the signature element does, and anything the owner must supply.", "")}`;
  const indexPath = path.join(b.folder, "index.html");
  const existing = b.revisionOf && fs.existsSync(indexPath) ? fs.readFileSync(indexPath, "utf8") : "";
  const userContent = existing
    ? `${promptFor(b)}\n\nHere is the current index.html. Return the complete updated index.html with only the requested changes:\n\n${existing}`
    : b.brief;
  const stream = anthropic().messages.stream({
    model: BUILD_FALLBACK_MODEL,
    max_tokens: 32000,
    system,
    messages: [{ role: "user", content: userContent }],
  });
  run.stop = () => stream.abort();
  let chars = 0;
  let lastWrite = 0;
  stream.on("text", (t) => {
    if (run.cancelled) return;
    chars += t.length;
    if (Date.now() - lastWrite > 4000) {
      lastWrite = Date.now();
      void setBuild(b.id, { progress: `Claude is writing the page… ${Math.round(chars / 1000)} KB` });
    }
  });
  const msg = await stream.finalMessage();
  run.stop = undefined;
  if (run.cancelled) return "";
  const text = msg.content.map((c) => (c.type === "text" ? c.text : "")).join("");
  const html = text.slice(Math.max(0, text.search(/<!doctype html/i))).replace(/```\s*$/, "").trim();
  if (!/<html/i.test(html)) throw new Error("Claude's answer didn't contain a web page.");
  fs.writeFileSync(path.join(b.folder, "index.html"), html, "utf8");
  const note = `Claude (${BUILD_FALLBACK_MODEL}) wrote index.html (${Math.round(html.length / 1000)} KB).${msg.stop_reason === "max_tokens" ? " It ran out of room, so the end of the page may be cut off." : ""}`;
  fs.writeFileSync(path.join(b.folder, "result.txt"), note, "utf8");
  return note;
}

/** Files in a build folder, for the page. */
export function buildFiles(folder: string): { name: string; size: number }[] {
  try {
    return fs
      .readdirSync(folder, { withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => ({ name: d.name, size: fs.statSync(path.join(folder, d.name)).size }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

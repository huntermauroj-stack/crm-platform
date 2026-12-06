"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { approvals, DEPARTMENTS } from "@/db/schema";
import { writeConfig } from "./config";
import { logActivity, pauseState, setAllPaused, setDepartmentPaused, syncAgentFeed } from "./agent-feed";

function refresh() {
  revalidatePath("/", "layout");
}

export async function decideApproval(id: number, decision: "approved" | "declined") {
  const [a] = await db.select().from(approvals).where(eq(approvals.id, id));
  if (!a || a.status !== "waiting") return;
  await db.update(approvals).set({ status: decision, decidedAt: new Date() }).where(eq(approvals.id, id));
  await logActivity({
    department: a.department,
    text: `${decision === "approved" ? "You approved" : "You said no to"}: ${a.title}`,
    result: decision === "approved" ? "Approved" : "Declined",
    status: "info",
  });
  if (a.source === "n8n") syncAgentFeed().catch(() => {});
  refresh();
}

export async function toggleDepartment(department: string) {
  if (!(DEPARTMENTS as readonly string[]).includes(department)) return;
  const nowPaused = !pauseState().departments.includes(department);
  setDepartmentPaused(department, nowPaused);
  await logActivity({ department, text: nowPaused ? "Department paused by you" : "Department turned back on by you", status: nowPaused ? "paused" : "info", result: nowPaused ? "Paused" : "Live" });
  syncAgentFeed().catch(() => {});
  refresh();
}

export async function setStopAll(stop: boolean) {
  setAllPaused(stop);
  for (const d of DEPARTMENTS)
    await logActivity({ department: d, text: stop ? "Stopped with Stop all" : "Started again after Stop all", status: stop ? "paused" : "info", result: stop ? "Stopped" : "Live" });
  syncAgentFeed().catch(() => {});
  refresh();
}

export async function syncFeedNow() {
  await syncAgentFeed();
  refresh();
}

export async function saveAgentFeed(fd: FormData) {
  if (fd.get("remove")) writeConfig({ agentFeedUrl: undefined, agentFeedToken: undefined, agentFeedLastSync: undefined });
  else {
    const url = String(fd.get("agentFeedUrl") ?? "").trim();
    const token = String(fd.get("agentFeedToken") ?? "").trim();
    if (url && !/^https:\/\//.test(url)) throw new Error("The feed address must start with https://");
    writeConfig({ ...(url ? { agentFeedUrl: url } : {}), ...(token ? { agentFeedToken: token } : {}) });
    if (url) await syncAgentFeed();
  }
  refresh();
}

// ---------- Direct the team (messages to Claude) ----------

export async function sendDirection(fd: FormData) {
  const { isRecipient, sendTeamMessage } = await import("./team-messages");
  const toWho = String(fd.get("to") ?? "");
  const text = String(fd.get("text") ?? "").trim();
  if (!text || !isRecipient(toWho)) return;
  await sendTeamMessage(toWho, text.slice(0, 8000));
  revalidatePath("/team");
}

export async function resendDirection(id: number) {
  const { resendTeamMessage } = await import("./team-messages");
  await resendTeamMessage(id);
  revalidatePath("/team");
}

export async function saveClaudeLink(fd: FormData) {
  const { validFireUrl, fireClaude } = await import("./team-messages");
  if (fd.get("remove")) {
    writeConfig({ claudeFireUrl: undefined, claudeFireToken: undefined, claudeLastCheck: undefined });
  } else {
    const url = String(fd.get("claudeFireUrl") ?? "").trim();
    const token = String(fd.get("claudeFireToken") ?? "").trim();
    if (url && !validFireUrl(url))
      throw new Error("That isn't a Claude fire URL. It looks like https://api.anthropic.com/v1/claude_code/routines/trig_.../fire");
    if (token && !token.startsWith("sk-ant-")) throw new Error("That isn't a Claude task token. It starts with sk-ant-oat01-");
    writeConfig({ ...(url ? { claudeFireUrl: url } : {}), ...(token ? { claudeFireToken: token } : {}) });
    if (fd.get("test")) {
      const r = await fireClaude("To: Project manager · Rapport link test\n\nTest message from Rapport Settings to check the link works. No work needed; just reply in the project chat: \"From Rapport: link works.\"");
      writeConfig({ claudeLastCheck: r.ok ? { at: Date.now(), ok: true } : { at: Date.now(), ok: false, error: r.error } });
    }
  }
  refresh();
}

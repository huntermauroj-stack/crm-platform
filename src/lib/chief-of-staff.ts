import "server-only";
import { desc, isNull, sql } from "drizzle-orm";
import type Anthropic from "@anthropic-ai/sdk";
import { db } from "@/db";
import { chiefMessages, contacts, deals, DEPARTMENTS, tasks } from "@/db/schema";
import { aiConfigured, anthropic } from "./ai";
import { departmentStats, pauseState, recentActivity, waitingApprovals } from "./agent-feed";
import { claudeLinked, PROJECT_MANAGER, recentTeamMessages, sendTeamMessage } from "./team-messages";
import { startOfToday } from "./format";

/** Lightest model that holds a short chat and picks who to hand work to. Override with CHIEF_MODEL. */
export const CHIEF_MODEL = process.env.CHIEF_MODEL ?? "claude-haiku-5-5";
const HISTORY = 14;

export type Delegation = { to: string; task: string; ref?: string; ok: boolean; error?: string };

const BRIEF = `You are Duet, Chief of staff for Hunter Mauro, founder of Mauro Web & AI (launching Jan 2027). Hunter talks to you inside Rapport OS, his business app, so he does not have to switch to a Claude window.
The business: custom websites for local trades (Charlotte, NC area). Plans: Care $150/mo, Care Plus $250/mo (adds AI visibility + extra security), Own It $1,800 one-time. Hunter is the only person who talks to customers (calls, meetings). Claude and the agents do fulfillment, operations and logistics.
Your team: a Project manager (Claude, in Hunter's Claude project) runs six departments: ${DEPARTMENTS.join(", ")}. You cannot change Rapport's data or run tools yourself. Your job: answer questions from the live snapshot below, and hand real work to the Project manager or a department with the delegate tool.
Rules:
- Be short: one to four sentences, plain words, no headings. Hunter skims.
- Answer from the snapshot. If it isn't in the snapshot, say you don't know and offer to ask the team; never invent numbers, leads or results.
- Hand off work with delegate. Pick the department that owns it, or "Project manager" when it's unclear, cross-department, or a change to Rapport itself. Write the task so someone with no context can do it, and include names, places and numbers Hunter gave you.
- Say in your reply what you're sending and to whom, then call delegate. Never claim the work is done; the team reports back in Hunter's Claude project chat.
- Hunter's OK is always required before: spending money, first contact with anyone, contracts, a client site going live. Delegating is fine (the team will stop and ask him), but you can never approve anything for him. Approvals are buttons on his Dashboard.
- Don't delegate for a plain question you can answer, or for chit-chat.`;

async function snapshot(page: string | null) {
  const [approvals, stats, activity, [{ n: dueTasks }], [{ n: totalContacts }], [{ n: openDeals }], sent] = await Promise.all([
    waitingApprovals(),
    departmentStats(startOfToday()),
    recentActivity(8),
    db.select({ n: sql<number>`count(*)` }).from(tasks).where(isNull(tasks.completedAt)),
    db.select({ n: sql<number>`count(*)` }).from(contacts),
    db.select({ n: sql<number>`count(*)` }).from(deals),
    recentTeamMessages(5),
  ]);
  const pause = pauseState();
  const lines: string[] = [];
  lines.push(`Now: ${new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "full", timeStyle: "short" })} ET. Hunter is on page: ${page ?? "unknown"}.`);
  lines.push(`Rapport: ${totalContacts} contacts, ${openDeals} deals, ${dueTasks} open tasks.`);
  lines.push(`Agents: ${pause.all ? "ALL STOPPED (Stop all is on)" : pause.departments.length ? `paused: ${pause.departments.join(", ")}` : "all departments live"}. Linked to the Claude project: ${claudeLinked() ? "yes" : "NO (handoffs will fail until he links it in Settings)"}.`);
  lines.push(`Waiting on Hunter's OK (${approvals.length}): ${approvals.slice(0, 8).map((a) => `[${a.department}] ${a.title}`).join("; ") || "nothing"}.`);
  lines.push(`Done today per department: ${stats.map((s) => `${s.department} ${s.done}`).join(", ")}.`);
  lines.push(`Latest activity: ${activity.map((a) => `${a.department}: ${a.text}`).join(" | ") || "none yet"}.`);
  lines.push(`His recent direct messages to the team: ${sent.map((m) => `to ${m.toWho} (${m.status}): ${m.text.slice(0, 80)}`).join(" | ") || "none"}.`);
  return lines.join("\n");
}

const DELEGATE_TOOL: Anthropic.Tool = {
  name: "delegate",
  description:
    "Hand a task to the Project manager or one department of Hunter's team. Use for any real work (find leads, draft, build, check, change something). Not for questions you can answer yourself.",
  input_schema: {
    type: "object",
    properties: {
      to: { type: "string", enum: [PROJECT_MANAGER, ...DEPARTMENTS], description: "Who should do it." },
      task: { type: "string", description: "A self-contained task: what to do, for whom, where, how many, by when. Include details Hunter gave." },
    },
    required: ["to", "task"],
  },
};

export async function chiefHistory(limit = 40) {
  const rows = await db.select().from(chiefMessages).orderBy(desc(chiefMessages.id)).limit(limit);
  return rows.reverse();
}

export async function clearChief() {
  await db.delete(chiefMessages);
}

export async function askChief(text: string, page: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!aiConfigured()) return { ok: false, error: "Add your Anthropic API key in Settings first." };
  const past = await db.select().from(chiefMessages).orderBy(desc(chiefMessages.id)).limit(HISTORY);
  past.reverse();
  while (past.length && past[0].role !== "user") past.shift();
  const messages: Anthropic.MessageParam[] = [
    ...past.map((m) => ({ role: m.role, content: m.text }) as Anthropic.MessageParam),
    { role: "user", content: text },
  ];

  let res: Anthropic.Message;
  try {
    res = await anthropic().messages.create({
      model: CHIEF_MODEL,
      max_tokens: 700,
      system: `${BRIEF}\n\nLIVE SNAPSHOT\n${await snapshot(page)}`,
      tools: [DELEGATE_TOOL],
      messages,
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  await db.insert(chiefMessages).values({ role: "user", text: text.slice(0, 8000), page });

  const delegations: Delegation[] = [];
  let reply = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  for (const b of res.content) {
    if (b.type !== "tool_use" || b.name !== "delegate") continue;
    const input = b.input as { to?: string; task?: string };
    const to = [PROJECT_MANAGER, ...DEPARTMENTS].find((d) => d === input.to);
    const task = String(input.task ?? "").trim();
    if (!to || !task) continue;
    const payload = `Hunter said (in Rapport, to the Chief of staff): "${text.slice(0, 2000)}"\n\nChief of staff's task for ${to}:\n${task}`;
    const r = await sendTeamMessage(to, payload);
    delegations.push(r.ok ? { to, task, ok: true } : { to, task, ok: false, error: r.error });
  }
  if (!reply) reply = delegations.length ? `Sending that to ${delegations.map((d) => d.to).join(" and ")}.` : "I'm not sure what you need. Can you say it another way?";
  if (delegations.some((d) => !d.ok)) reply += "\n\nHeads up: I couldn't send it. See the note below the message.";

  await db.insert(chiefMessages).values({ role: "assistant", text: reply, delegations: delegations.length ? JSON.stringify(delegations) : null, page });
  return { ok: true };
}

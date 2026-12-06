"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { automationRules, CONTACT_STATUSES, type ContactStatus } from "@/db/schema";
import { pausedDepartments, setAllPausedConfig, setDepartmentPausedConfig } from "./automations-config";
import { DEPARTMENTS, parseActions, RULE_TEMPLATES, TRIGGER_KEYS, TRIGGERS, triggerOptions, type TriggerKey } from "./automation-defs";
import { runTimedAutomations } from "./automations";

function refresh() {
  revalidatePath("/", "layout");
}

function str(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function ruleFields(fd: FormData) {
  const trigger = str(fd, "trigger") as TriggerKey | null;
  if (!trigger || !TRIGGER_KEYS.includes(trigger)) throw new Error("Pick what starts the rule");
  const actions = parseActions(str(fd, "actions") ?? "[]");
  if (!actions.length) throw new Error("Add at least one action");
  const dept = str(fd, "department");
  const value = str(fd, "triggerValue");
  const opts = triggerOptions(trigger);
  const days = Number(str(fd, "days"));
  const status = str(fd, "onlyStatus") as ContactStatus | null;
  return {
    name: str(fd, "name") ?? "Untitled rule",
    department: dept && (DEPARTMENTS as readonly string[]).includes(dept) ? dept : "Sales Support",
    trigger,
    triggerValue: TRIGGERS[trigger].value === "text" ? value : value && opts.includes(value) ? value : null,
    days: TRIGGERS[trigger].timed ? Math.max(1, Math.round(days) || 7) : null,
    onlyStatus: status && CONTACT_STATUSES.includes(status) ? status : null,
    onlyTag: str(fd, "onlyTag"),
    actions: JSON.stringify(actions),
  };
}

export async function saveRule(id: number | null, fd: FormData): Promise<{ error?: string }> {
  try {
    const f = ruleFields(fd);
    if (id) await db.update(automationRules).set({ ...f, updatedAt: new Date() }).where(eq(automationRules.id, id));
    else await db.insert(automationRules).values(f);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  refresh();
  return {};
}

export async function addTemplateRule(key: string) {
  const t = RULE_TEMPLATES.find((x) => x.key === key);
  if (!t) return;
  // A rule that needs your own webhook URL starts switched off until you paste it in.
  const needsSetup = t.actions.some((a) => a.kind === "webhook" && a.url.includes("your-n8n-url"));
  await db.insert(automationRules).values({
    name: t.name,
    department: t.department,
    trigger: t.trigger,
    triggerValue: t.triggerValue ?? null,
    days: t.days ?? null,
    onlyStatus: t.onlyStatus ?? null,
    actions: JSON.stringify(t.actions),
    enabled: !needsSetup,
  });
  refresh();
}

export async function toggleRule(id: number) {
  const r = await db.query.automationRules.findFirst({ where: eq(automationRules.id, id) });
  if (!r) return;
  await db.update(automationRules).set({ enabled: !r.enabled, updatedAt: new Date() }).where(eq(automationRules.id, id));
  refresh();
}

export async function deleteRule(id: number) {
  await db.delete(automationRules).where(eq(automationRules.id, id));
  refresh();
}

export async function setAllPaused(paused: boolean) {
  setAllPausedConfig(paused);
  refresh();
}

export async function toggleDepartmentPause(department: string) {
  setDepartmentPausedConfig(department, !pausedDepartments().includes(department));
  refresh();
}

export async function runChecksNow() {
  await runTimedAutomations();
  refresh();
}

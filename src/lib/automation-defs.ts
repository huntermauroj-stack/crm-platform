// Shared definitions for automation rules: safe to import from client components.
import { CALL_OUTCOMES, CONTACT_STATUSES, DEAL_STAGES, type ContactStatus, type DealStage } from "@/db/schema";

export const DEPARTMENTS = ["Lead Finder", "Sales Support", "Delivery", "Marketing", "Finance", "Maintenance"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const TRIGGERS = {
  deal_stage: { label: "A deal moves to a stage", value: "stage", timed: false },
  call_logged: { label: "A call is logged", value: "outcome", timed: false },
  contact_status: { label: "A contact's status changes", value: "status", timed: false },
  contact_created: { label: "A contact is added by hand", value: null, timed: false },
  task_done: { label: "A task is checked off", value: "text", timed: false },
  contact_idle: { label: "Nobody has talked to a contact in a while", value: null, timed: true },
  deal_stuck: { label: "A deal sits in one stage too long", value: "stage", timed: true },
} as const;
export type TriggerKey = keyof typeof TRIGGERS;
export const TRIGGER_KEYS = Object.keys(TRIGGERS) as TriggerKey[];

export const TASK_TYPES = ["call", "email", "todo", "meeting"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export type AutomationAction =
  | { kind: "task"; title: string; taskType: TaskType; dueDays: number }
  | { kind: "status"; status: ContactStatus }
  | { kind: "tag"; tag: string }
  | { kind: "list"; listId: number }
  | { kind: "deal_stage"; stage: DealStage }
  | { kind: "note"; text: string }
  | { kind: "webhook"; url: string; needsApproval?: boolean };
export type ActionKind = AutomationAction["kind"];

export const ACTION_LABELS: Record<ActionKind, string> = {
  task: "Create a task",
  status: "Set the contact's status",
  tag: "Add a tag",
  list: "Add to a call list",
  deal_stage: "Move the deal to a stage",
  note: "Add a note to the timeline",
  webhook: "Send to n8n (webhook)",
};

export const MERGE_HELP = "Merge fields: {name} {first} {company} {deal} {stage}";

/** Checks and cleans actions coming from the form or the database. Drops anything malformed. */
export function parseActions(raw: unknown): AutomationAction[] {
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  const out: AutomationAction[] = [];
  for (const a of arr as Record<string, unknown>[]) {
    if (!a || typeof a !== "object") continue;
    const s = (k: string) => (typeof a[k] === "string" ? (a[k] as string).trim() : "");
    switch (a.kind) {
      case "task": {
        const title = s("title");
        const taskType = TASK_TYPES.includes(a.taskType as TaskType) ? (a.taskType as TaskType) : "todo";
        const dueDays = Math.max(0, Math.min(3650, Math.round(Number(a.dueDays) || 0)));
        if (title) out.push({ kind: "task", title, taskType, dueDays });
        break;
      }
      case "status":
        if (CONTACT_STATUSES.includes(a.status as ContactStatus)) out.push({ kind: "status", status: a.status as ContactStatus });
        break;
      case "tag":
        if (s("tag")) out.push({ kind: "tag", tag: s("tag").replace(/,/g, " ") });
        break;
      case "list": {
        const listId = Number(a.listId);
        if (Number.isInteger(listId) && listId > 0) out.push({ kind: "list", listId });
        break;
      }
      case "deal_stage":
        if (DEAL_STAGES.includes(a.stage as DealStage)) out.push({ kind: "deal_stage", stage: a.stage as DealStage });
        break;
      case "note":
        if (s("text")) out.push({ kind: "note", text: s("text") });
        break;
      case "webhook":
        if (/^https?:\/\//i.test(s("url"))) out.push({ kind: "webhook", url: s("url"), needsApproval: a.needsApproval === true });
        break;
    }
  }
  return out;
}

/** Valid values for a trigger's "which one" dropdown. */
export function triggerOptions(trigger: TriggerKey): readonly string[] {
  switch (TRIGGERS[trigger].value) {
    case "stage":
      return DEAL_STAGES;
    case "outcome":
      return CALL_OUTCOMES;
    case "status":
      return CONTACT_STATUSES;
    default:
      return [];
  }
}

export type RuleTemplate = {
  key: string;
  name: string;
  why: string;
  department: Department;
  trigger: TriggerKey;
  triggerValue?: string;
  days?: number;
  onlyStatus?: ContactStatus;
  actions: AutomationAction[];
};

/** Ready-made rules Hunter can add with one click (and then edit). */
export const RULE_TEMPLATES: RuleTemplate[] = [
  {
    key: "won-onboarding",
    name: "Deal won: start onboarding",
    why: "Every new client gets the same setup steps, so nothing is forgotten.",
    department: "Delivery",
    trigger: "deal_stage",
    triggerValue: "won",
    actions: [
      { kind: "task", title: "Send service agreement to {company}", taskType: "email", dueDays: 0 },
      { kind: "task", title: "Send Stripe payment link to {company}", taskType: "email", dueDays: 0 },
      { kind: "task", title: "Collect logo, photos and service list from {name}", taskType: "todo", dueDays: 2 },
      { kind: "task", title: "Build {company} site from the preview", taskType: "todo", dueDays: 5 },
      { kind: "task", title: "Go-live review with {name} (your OK before launch)", taskType: "meeting", dueDays: 10 },
      { kind: "tag", tag: "onboarding" },
    ],
  },
  {
    key: "meeting-prep",
    name: "Meeting booked: prep task",
    why: "A reminder to open their preview site and reviews before the call.",
    department: "Sales Support",
    trigger: "call_logged",
    triggerValue: "meeting_booked",
    actions: [{ kind: "task", title: "Prep for preview call with {name}: open preview, read reviews", taskType: "todo", dueDays: 0 }],
  },
  {
    key: "not-interested-later",
    name: "Not interested: try again in 90 days",
    why: "Timing changes. A soft check-in later costs nothing.",
    department: "Sales Support",
    trigger: "call_logged",
    triggerValue: "not_interested",
    actions: [
      { kind: "tag", tag: "not-now" },
      { kind: "task", title: "Check back in with {name} at {company}", taskType: "call", dueDays: 90 },
    ],
  },
  {
    key: "proposal-nudge",
    name: "Proposal sitting 5 days: nudge",
    why: "Most deals die from silence. This reminds you to follow up.",
    department: "Sales Support",
    trigger: "deal_stuck",
    triggerValue: "proposal",
    days: 5,
    actions: [{ kind: "task", title: "Nudge {name} about the {deal} proposal", taskType: "call", dueDays: 0 }],
  },
  {
    key: "client-checkin",
    name: "Client quiet 30 days: check in",
    why: "Keeps Care clients feeling looked after, which keeps them paying.",
    department: "Maintenance",
    trigger: "contact_idle",
    onlyStatus: "client",
    days: 30,
    actions: [{ kind: "task", title: "Check in with {name}: any site changes this month?", taskType: "call", dueDays: 0 }],
  },
  {
    key: "lost-revisit",
    name: "Deal lost: revisit in 6 months",
    why: "A lost deal is often a not-yet.",
    department: "Sales Support",
    trigger: "deal_stage",
    triggerValue: "lost",
    actions: [{ kind: "task", title: "Revisit {company}: still no website?", taskType: "call", dueDays: 180 }],
  },
  {
    key: "client-finance",
    name: "New client: tell Finance (n8n)",
    why: "Sends the new client to n8n so billing and the daily email pick it up. Paste your n8n webhook URL first.",
    department: "Finance",
    trigger: "contact_status",
    triggerValue: "client",
    actions: [{ kind: "webhook", url: "https://your-n8n-url/webhook/rapport" }],
  },
];

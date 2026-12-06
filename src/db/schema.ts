import { sql } from "drizzle-orm";
import { integer, real, sqliteTable, text, index, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";

const id = () => integer("id").primaryKey({ autoIncrement: true });
const createdAt = () =>
  integer("created_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`);
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`);

export const companies = sqliteTable("companies", {
  id: id(),
  name: text("name").notNull(),
  domain: text("domain"),
  industry: text("industry"),
  size: text("size"),
  location: text("location"),
  phone: text("phone"),
  linkedinUrl: text("linkedin_url"),
  description: text("description"),
  techStack: text("tech_stack"),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const CONTACT_STATUSES = ["prospect", "lead", "opportunity", "client", "past_client", "do_not_contact"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const contacts = sqliteTable(
  "contacts",
  {
    id: id(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    title: text("title"),
    email: text("email"),
    phone: text("phone"),
    mobile: text("mobile"),
    linkedinUrl: text("linkedin_url"),
    location: text("location"),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    status: text("status").$type<ContactStatus>().notNull().default("prospect"),
    source: text("source"),
    tags: text("tags"),
    painPoints: text("pain_points"),
    notes: text("notes"),
    /** 0-100 "call first" score from reviews, rating, website problems and whether we know the owner's name. */
    leadScore: integer("lead_score"),
    lastContactedAt: integer("last_contacted_at", { mode: "timestamp" }),
    nextFollowUpAt: integer("next_follow_up_at", { mode: "timestamp" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("contacts_company_idx").on(t.companyId), index("contacts_status_idx").on(t.status), index("contacts_score_idx").on(t.leadScore)],
);

export const DEAL_STAGES = [
  "new_lead",
  "contacted",
  "discovery",
  "proposal",
  "negotiation",
  "won",
  "lost",
] as const;
export type DealStage = (typeof DEAL_STAGES)[number];

export const deals = sqliteTable(
  "deals",
  {
    id: id(),
    name: text("name").notNull(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    stage: text("stage").$type<DealStage>().notNull().default("new_lead"),
    value: real("value"),
    billing: text("billing").$type<"one_time" | "monthly" | "annual">().default("one_time"),
    service: text("service"),
    expectedCloseAt: integer("expected_close_at", { mode: "timestamp" }),
    notes: text("notes"),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("deals_stage_idx").on(t.stage)],
);

export const ACTIVITY_TYPES = ["call", "note", "email", "meeting", "sms", "linkedin"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const CALL_OUTCOMES = [
  "connected",
  "meeting_booked",
  "not_interested",
  "call_back",
  "voicemail",
  "no_answer",
  "gatekeeper",
  "wrong_number",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const activities = sqliteTable(
  "activities",
  {
    id: id(),
    type: text("type").$type<ActivityType>().notNull(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "cascade" }),
    dealId: integer("deal_id").references(() => deals.id, { onDelete: "set null" }),
    outcome: text("outcome").$type<CallOutcome>(),
    subject: text("subject"),
    body: text("body"),
    durationSec: integer("duration_sec"),
    recordingId: integer("recording_id"),
    /** Source id for synced items, e.g. "gmail:<id>" or "gcal:<id>". */
    externalId: text("external_id"),
    /** Set on emails sent as part of a campaign (bulk send). */
    campaignId: integer("campaign_id").references(() => emailCampaigns.id, { onDelete: "set null" }),
    /** When call notes were scanned for problems (Opportunities). */
    problemsScannedAt: integer("problems_scanned_at", { mode: "timestamp" }),
    occurredAt: integer("occurred_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
    createdAt: createdAt(),
  },
  (t) => [
    index("activities_contact_idx").on(t.contactId),
    index("activities_campaign_idx").on(t.campaignId),
    index("activities_occurred_idx").on(t.occurredAt),
    uniqueIndex("activities_external_idx").on(t.externalId),
  ],
);

export const tasks = sqliteTable(
  "tasks",
  {
    id: id(),
    title: text("title").notNull(),
    type: text("type").$type<"call" | "email" | "todo" | "meeting">().notNull().default("todo"),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    dealId: integer("deal_id").references(() => deals.id, { onDelete: "set null" }),
    dueAt: integer("due_at", { mode: "timestamp" }),
    completedAt: integer("completed_at", { mode: "timestamp" }),
    notes: text("notes"),
    externalId: text("external_id"),
    createdAt: createdAt(),
  },
  (t) => [index("tasks_due_idx").on(t.dueAt), uniqueIndex("tasks_external_idx").on(t.externalId)],
);

export const lists = sqliteTable("lists", {
  id: id(),
  name: text("name").notNull(),
  description: text("description"),
  callScript: text("call_script"),
  createdAt: createdAt(),
});

export const listMembers = sqliteTable(
  "list_members",
  {
    listId: integer("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    contactId: integer("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    lastOutcome: text("last_outcome").$type<CallOutcome>(),
    attempts: integer("attempts").notNull().default(0),
    lastAttemptAt: integer("last_attempt_at", { mode: "timestamp" }),
    done: integer("done", { mode: "boolean" }).notNull().default(false),
    addedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.contactId] })],
);

export const RECORDING_STATUSES = ["uploaded", "transcribing", "transcribed", "analyzing", "done", "error"] as const;
export type RecordingStatus = (typeof RECORDING_STATUSES)[number];

export const recordings = sqliteTable("recordings", {
  id: id(),
  contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  activityId: integer("activity_id"),
  fileName: text("file_name").notNull(),
  filePath: text("file_path").notNull(),
  durationSec: integer("duration_sec"),
  status: text("status").$type<RecordingStatus>().notNull().default("uploaded"),
  progress: text("progress"),
  error: text("error"),
  transcript: text("transcript"),
  /** JSON-encoded CallAnalysis */
  analysis: text("analysis"),
  analysisAppliedAt: integer("analysis_applied_at", { mode: "timestamp" }),
  createdAt: createdAt(),
});

export const SOLVABILITY = ["yes", "partially", "no"] as const;
export type Solvability = (typeof SOLVABILITY)[number];

export const IDEA_KINDS = ["service", "product", "build"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

export const PROBLEM_STATUSES = ["open", "can_solve_now", "pitched", "solved", "not_a_fit"] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

/** A business problem a prospect or client mentioned, tracked so it can be revisited as offers change. */
export const problems = sqliteTable(
  "problems",
  {
    id: id(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    activityId: integer("activity_id").references(() => activities.id, { onDelete: "set null" }),
    recordingId: integer("recording_id").references(() => recordings.id, { onDelete: "set null" }),
    /** Short normalized theme used to group the same problem across prospects. */
    theme: text("theme").notNull(),
    title: text("title").notNull(),
    detail: text("detail"),
    /** Can it be solved with the offers you had when it was recorded/re-checked? */
    solvable: text("solvable").$type<Solvability>().notNull().default("no"),
    solvableNote: text("solvable_note"),
    /** Claude's suggestion: a service to sell, a product to offer, or something to build that fixes this. */
    idea: text("idea"),
    ideaKind: text("idea_kind").$type<IdeaKind>(),
    status: text("status").$type<ProblemStatus>().notNull().default("open"),
    source: text("source").$type<"recording" | "notes" | "manual">().notNull().default("manual"),
    checkedAt: integer("checked_at", { mode: "timestamp" }),
    createdAt: createdAt(),
  },
  (t) => [index("problems_theme_idx").on(t.theme), index("problems_contact_idx").on(t.contactId)],
);

export type Problem = typeof problems.$inferSelect;
export type Company = typeof companies.$inferSelect;
export type Contact = typeof contacts.$inferSelect;
export type Deal = typeof deals.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type List = typeof lists.$inferSelect;
export type ListMember = typeof listMembers.$inferSelect;
export type Recording = typeof recordings.$inferSelect;

/** Saved email templates. Merge fields: {first} {name} {company} {preview} {website} {issue}. */
export const emailTemplates = sqliteTable("email_templates", {
  id: id(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One bulk send: what was sent and to whom (the sends are activities with this campaign id). */
export const emailCampaigns = sqliteTable("email_campaigns", {
  id: id(),
  name: text("name").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

/**
 * "When this happens, do that" rules. Triggers and actions are defined in src/lib/automation-defs.ts;
 * the engine that runs them is src/lib/automations.ts.
 */
export const automationRules = sqliteTable("automation_rules", {
  id: id(),
  name: text("name").notNull(),
  /** Which department owns the rule (Lead Finder, Sales Support, Delivery, Marketing, Finance, Maintenance). */
  department: text("department").notNull().default("Sales Support"),
  trigger: text("trigger").notNull(),
  /** Narrows the trigger: a deal stage, call outcome, contact status, or text a task title contains. Empty = any. */
  triggerValue: text("trigger_value"),
  /** For time-based triggers: how many days. */
  days: integer("days"),
  /** Only run for contacts with this status. */
  onlyStatus: text("only_status"),
  /** Only run for contacts with this tag. */
  onlyTag: text("only_tag"),
  /** JSON array of AutomationAction. */
  actions: text("actions").notNull().default("[]"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  runCount: integer("run_count").notNull().default(0),
  lastRunAt: integer("last_run_at", { mode: "timestamp" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** One time a rule ran, for the history list and so time-based rules fire once per contact or deal. */
export const automationRuns = sqliteTable(
  "automation_runs",
  {
    id: id(),
    ruleId: integer("rule_id")
      .notNull()
      .references(() => automationRules.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    dealId: integer("deal_id").references(() => deals.id, { onDelete: "set null" }),
    ok: integer("ok", { mode: "boolean" }).notNull().default(true),
    /** What the rule did, in plain words. */
    detail: text("detail"),
    createdAt: createdAt(),
  },
  (t) => [
    index("automation_runs_rule_contact_idx").on(t.ruleId, t.contactId),
    index("automation_runs_rule_deal_idx").on(t.ruleId, t.dealId),
    index("automation_runs_created_idx").on(t.createdAt),
  ],
);

export type AutomationRule = typeof automationRules.$inferSelect;
export type AutomationRun = typeof automationRuns.$inferSelect;

/** Who changed what: you, an automation rule, Gmail sync, or an agent. Status and stage changes can be undone. */
export const changeLog = sqliteTable(
  "change_log",
  {
    id: id(),
    /** "you", "automation", "sync", "agent", "form" */
    actor: text("actor").notNull().default("you"),
    /** Rule or agent name when the actor isn't you. */
    actorName: text("actor_name"),
    entity: text("entity").$type<"contact" | "deal" | "task" | "company" | "invoice" | "project">().notNull(),
    entityId: integer("entity_id"),
    /** Readable name of the record at the time, e.g. "Joe Smith" or "Smith Plumbing". */
    label: text("label"),
    /** created, deleted, status, stage, tags, ... */
    field: text("field").notNull(),
    before: text("before"),
    after: text("after"),
    undoneAt: integer("undone_at", { mode: "timestamp" }),
    createdAt: createdAt(),
  },
  (t) => [index("change_log_created_idx").on(t.createdAt), index("change_log_entity_idx").on(t.entity, t.entityId)],
);
export type ChangeLogEntry = typeof changeLog.$inferSelect;

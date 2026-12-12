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
    entity: text("entity").$type<"contact" | "deal" | "task" | "company" | "invoice" | "project" | "contract">().notNull(),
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

// ---------- Billing ----------

export const PLANS = ["care", "care_plus", "ai_visibility", "own_it", "custom"] as const;
export type Plan = (typeof PLANS)[number];
export const SUB_STATUSES = ["active", "paused", "cancelled", "paid_off"] as const;
export type SubStatus = (typeof SUB_STATUSES)[number];

/** A client's plan: what they pay, how often, and when the next payment is due. */
export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: id(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    dealId: integer("deal_id").references(() => deals.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    plan: text("plan").$type<Plan>().notNull().default("care"),
    amount: real("amount").notNull(),
    interval: text("interval").$type<"monthly" | "one_time">().notNull().default("monthly"),
    status: text("status").$type<SubStatus>().notNull().default("active"),
    startedAt: integer("started_at", { mode: "timestamp" }),
    nextDueAt: integer("next_due_at", { mode: "timestamp" }),
    /** Stripe payment link for this client, if any. */
    paymentLink: text("payment_link"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("subscriptions_due_idx").on(t.nextDueAt)],
);

export const payments = sqliteTable(
  "payments",
  {
    id: id(),
    subscriptionId: integer("subscription_id").references(() => subscriptions.id, { onDelete: "cascade" }),
    amount: real("amount").notNull(),
    /** "payment" or "late_fee" or "extra" ($75/hr work) */
    kind: text("kind").$type<"payment" | "late_fee" | "extra">().notNull().default("payment"),
    paidAt: integer("paid_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
    method: text("method"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("payments_sub_idx").on(t.subscriptionId)],
);

// ---------- Client site monitor ----------

export const sites = sqliteTable("sites", {
  id: id(),
  contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  url: text("url").notNull(),
  label: text("label"),
  lastCheckedAt: integer("last_checked_at", { mode: "timestamp" }),
  up: integer("up", { mode: "boolean" }),
  statusCode: integer("status_code"),
  responseMs: integer("response_ms"),
  lastError: text("last_error"),
  downSince: integer("down_since", { mode: "timestamp" }),
  sslExpiresAt: integer("ssl_expires_at", { mode: "timestamp" }),
  domainExpiresAt: integer("domain_expires_at", { mode: "timestamp" }),
  /** Domain expiry comes from RDAP and changes rarely, so it's checked once a day. */
  domainCheckedAt: integer("domain_checked_at", { mode: "timestamp" }),
  createdAt: createdAt(),
});

export const siteChecks = sqliteTable(
  "site_checks",
  {
    id: id(),
    siteId: integer("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    statusCode: integer("status_code"),
    responseMs: integer("response_ms"),
    checkedAt: integer("checked_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
  },
  (t) => [index("site_checks_site_idx").on(t.siteId, t.checkedAt)],
);

// ---------- Delivery ----------

export const PROJECT_STAGES = ["kickoff", "content", "build", "review", "live"] as const;
export type ProjectStage = (typeof PROJECT_STAGES)[number];

/** Building one client's site, from signed contract to live. */
export const projects = sqliteTable("projects", {
  id: id(),
  name: text("name").notNull(),
  contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
  dealId: integer("deal_id").references(() => deals.id, { onDelete: "set null" }),
  stage: text("stage").$type<ProjectStage>().notNull().default("kickoff"),
  dueAt: integer("due_at", { mode: "timestamp" }),
  previewUrl: text("preview_url"),
  liveUrl: text("live_url"),
  /** Your OK before the site goes live. */
  approvedAt: integer("approved_at", { mode: "timestamp" }),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const projectSteps = sqliteTable(
  "project_steps",
  {
    id: id(),
    projectId: integer("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    stage: text("stage").$type<ProjectStage>().notNull(),
    title: text("title").notNull(),
    doneAt: integer("done_at", { mode: "timestamp" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("project_steps_project_idx").on(t.projectId)],
);

// ---------- Follow-up sequences ----------

/** A series of follow-up emails. steps = JSON [{ days, subject, body }], days counted from the previous step. */
export const sequences = sqliteTable("sequences", {
  id: id(),
  name: text("name").notNull(),
  steps: text("steps").notNull().default("[]"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
});

export const sequenceEnrollments = sqliteTable(
  "sequence_enrollments",
  {
    id: id(),
    sequenceId: integer("sequence_id")
      .notNull()
      .references(() => sequences.id, { onDelete: "cascade" }),
    contactId: integer("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    /** Index of the next step to send. */
    step: integer("step").notNull().default(0),
    nextAt: integer("next_at", { mode: "timestamp" }),
    status: text("status").$type<"active" | "replied" | "finished" | "stopped" | "error">().notNull().default("active"),
    lastError: text("last_error"),
    startedAt: integer("started_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
    endedAt: integer("ended_at", { mode: "timestamp" }),
  },
  (t) => [uniqueIndex("sequence_enrollments_uniq").on(t.sequenceId, t.contactId), index("sequence_enrollments_next_idx").on(t.status, t.nextAt)],
);

// ---------- Saved views ----------

export const savedViews = sqliteTable("saved_views", {
  id: id(),
  page: text("page").notNull().default("contacts"),
  name: text("name").notNull(),
  /** The page's query string, e.g. "status=prospect&q=gastonia". */
  query: text("query").notNull(),
  createdAt: createdAt(),
});

// ---------- Time tracking ----------

export const timeEntries = sqliteTable(
  "time_entries",
  {
    id: id(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
    minutes: integer("minutes").notNull(),
    note: text("note"),
    workedAt: integer("worked_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
    createdAt: createdAt(),
  },
  (t) => [index("time_entries_worked_idx").on(t.workedAt)],
);

export type Subscription = typeof subscriptions.$inferSelect;
export type Payment = typeof payments.$inferSelect;
/** Google + AI visibility scorecards: 15 checks across 5 areas, run automatically from public info. */
export const scorecards = sqliteTable("scorecards", {
  id: id(),
  contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  trade: text("trade").notNull(),
  town: text("town").notNull(),
  website: text("website"),
  /** Businesses AI or Google Maps recommends instead, comma separated. */
  picks: text("picks"),
  /** JSON: { [checkId]: { score: 0 | 1 | 2 | null, note, source, auto } } plus run notes. */
  results: text("results").notNull(),
  total: integer("total"),
  createdAt: createdAt(),
});

export type Scorecard = typeof scorecards.$inferSelect;
export type Site = typeof sites.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectStep = typeof projectSteps.$inferSelect;
export type Sequence = typeof sequences.$inferSelect;
export type SequenceEnrollment = typeof sequenceEnrollments.$inferSelect;
export type SavedView = typeof savedViews.$inferSelect;
export type TimeEntry = typeof timeEntries.$inferSelect;
/** Rapport OS departments. The agents (n8n workflows and Claude tasks) each belong to one. */
export const DEPARTMENTS = ["Lead Finder", "Sales Support", "Delivery", "Marketing", "Finance", "Maintenance"] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** Everything an agent did: shown on the Dashboard feed and the Team activity log. */
export const agentActivity = sqliteTable(
  "agent_activity",
  {
    id: id(),
    department: text("department").notNull(),
    job: text("job"),
    text: text("text").notNull(),
    result: text("result"),
    status: text("status").$type<"done" | "info" | "waiting" | "problem" | "paused">().notNull().default("done"),
    link: text("link"),
    source: text("source").$type<"rapport" | "n8n" | "claude">().notNull().default("rapport"),
    externalId: text("external_id"),
    occurredAt: integer("occurred_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
    createdAt: createdAt(),
  },
  (t) => [index("agent_activity_when_idx").on(t.occurredAt), uniqueIndex("agent_activity_ext_idx").on(t.externalId)],
);

export const APPROVAL_GATES = ["spending", "first_contact", "contract", "goes_live", "goes_public", "other"] as const;
export type ApprovalGate = (typeof APPROVAL_GATES)[number];

/** Things an agent wants to do that need Hunter's OK first. Nothing goes out until approved. */
export const approvals = sqliteTable(
  "approvals",
  {
    id: id(),
    department: text("department").notNull(),
    gate: text("gate").$type<ApprovalGate>().notNull().default("other"),
    title: text("title").notNull(),
    detail: text("detail"),
    ctaLabel: text("cta_label"),
    link: text("link"),
    status: text("status").$type<"waiting" | "approved" | "declined">().notNull().default("waiting"),
    source: text("source").$type<"rapport" | "n8n" | "claude">().notNull().default("rapport"),
    externalId: text("external_id"),
    /** Set once the decision has been sent back to n8n. */
    reportedAt: integer("reported_at", { mode: "timestamp" }),
    decidedAt: integer("decided_at", { mode: "timestamp" }),
    createdAt: createdAt(),
  },
  (t) => [index("approvals_status_idx").on(t.status), uniqueIndex("approvals_ext_idx").on(t.externalId)],
);

export type AgentActivity = typeof agentActivity.$inferSelect;
export type Approval = typeof approvals.$inferSelect;

/** Messages Hunter sends to Claude (the project manager) or a department from the Team page. */
export const teamMessages = sqliteTable(
  "team_messages",
  {
    id: id(),
    /** Short id sent to Claude so its reply can find this message (r_xxxxxxxx). */
    ref: text("ref").notNull(),
    /** "Project manager" or one of DEPARTMENTS. */
    toWho: text("to_who").notNull(),
    text: text("text").notNull(),
    status: text("status").$type<"sending" | "sent" | "failed" | "answered">().notNull().default("sending"),
    sessionUrl: text("session_url"),
    error: text("error"),
    reply: text("reply"),
    replyLink: text("reply_link"),
    repliedAt: integer("replied_at", { mode: "timestamp" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("team_messages_ref_idx").on(t.ref), index("team_messages_when_idx").on(t.createdAt)],
);

export type TeamMessage = typeof teamMessages.$inferSelect;

export const CONTRACT_STATUSES = ["draft", "sent", "signed", "void"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

/** A client's service agreement: filled-in fields, the (editable) contract text, and where it is in signing. */
export const contracts = sqliteTable(
  "contracts",
  {
    id: id(),
    contactId: integer("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    companyId: integer("company_id").references(() => companies.id, { onDelete: "set null" }),
    dealId: integer("deal_id").references(() => deals.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    plan: text("plan").$type<Plan>().notNull().default("care"),
    status: text("status").$type<ContractStatus>().notNull().default("draft"),
    /** JSON object of {{field}} values. */
    fields: text("fields").notNull().default("{}"),
    /** The agreement text with {{field}} placeholders. Starts as the standard agreement; editable per client. */
    body: text("body").notNull(),
    sentTo: text("sent_to"),
    sentAt: integer("sent_at", { mode: "timestamp" }),
    gmailThreadId: text("gmail_thread_id"),
    signedName: text("signed_name"),
    signedAt: integer("signed_at", { mode: "timestamp" }),
    /** "gmail" (reply "I agree") or "google_esign" (Google eSignature from Drive). */
    signMethod: text("sign_method"),
    /** Google Drive: the folder and the PDF Rapport uploaded, and the signed copy Google made. */
    driveFolderId: text("drive_folder_id"),
    driveFileId: text("drive_file_id"),
    signedFileId: text("signed_file_id"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("contracts_contact_idx").on(t.contactId), index("contracts_status_idx").on(t.status)],
);
export type Contract = typeof contracts.$inferSelect;

/** Website / 3D build jobs. Run by GPT Astra through the Codex CLI on this PC, or by Claude when Codex isn't available. */
export const builds = sqliteTable(
  "builds",
  {
    id: id(),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    /** Absolute folder the build writes into. */
    folder: text("folder").notNull(),
    /** "auto" = Astra first, Claude if Astra can't run. "claude" = Claude only. */
    prefer: text("prefer").$type<"auto" | "claude">().notNull().default("auto"),
    effort: text("effort").$type<"low" | "medium" | "high">().notNull().default("high"),
    /** Who actually built it. */
    engine: text("engine").$type<"astra" | "claude">(),
    status: text("status").$type<"queued" | "running" | "done" | "failed" | "cancelled">().notNull().default("queued"),
    progress: text("progress"),
    /** Last part of the builder's output, for troubleshooting. */
    log: text("log"),
    /** The builder's final message. */
    result: text("result"),
    error: text("error"),
    /** Why Astra wasn't used, when Claude built it instead. */
    fallbackReason: text("fallback_reason"),
    projectId: integer("project_id").references(() => projects.id, { onDelete: "set null" }),
    startedAt: integer("started_at", { mode: "timestamp" }),
    finishedAt: integer("finished_at", { mode: "timestamp" }),
    createdAt: createdAt(),
  },
  (t) => [index("builds_when_idx").on(t.createdAt)],
);

export type Build = typeof builds.$inferSelect;

/** Typed conversation between Hunter and the Chief of staff (Duet) in Rapport. */
export const chiefMessages = sqliteTable(
  "chief_messages",
  {
    id: id(),
    role: text("role").$type<"user" | "assistant">().notNull(),
    text: text("text").notNull(),
    /** JSON: [{ to, task, ref, ok, error? }] for work the chief of staff handed off in this turn. */
    delegations: text("delegations"),
    /** Page Hunter was on when he wrote the message. */
    page: text("page"),
    createdAt: createdAt(),
  },
  (t) => [index("chief_messages_when_idx").on(t.createdAt)],
);

export type ChiefMessage = typeof chiefMessages.$inferSelect;

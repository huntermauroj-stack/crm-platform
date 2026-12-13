export const CONTACT_STATUSES = ["prospect", "lead", "opportunity", "client", "past_client", "do_not_contact"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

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

export const RECORDING_STATUSES = ["uploaded", "transcribing", "transcribed", "analyzing", "done", "error"] as const;
export type RecordingStatus = (typeof RECORDING_STATUSES)[number];

export const SOLVABILITY = ["yes", "partially", "no"] as const;
export type Solvability = (typeof SOLVABILITY)[number];

export const IDEA_KINDS = ["service", "product", "build"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

export const PROBLEM_STATUSES = ["open", "can_solve_now", "pitched", "solved", "not_a_fit"] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

export const PLANS = ["care", "care_plus", "ai_visibility", "own_it", "custom"] as const;
export type Plan = (typeof PLANS)[number];

export const SUB_STATUSES = ["active", "paused", "cancelled", "paid_off"] as const;
export type SubStatus = (typeof SUB_STATUSES)[number];

export const PROJECT_STAGES = ["kickoff", "content", "build", "review", "live"] as const;
export type ProjectStage = (typeof PROJECT_STAGES)[number];

/** Rapport OS departments. The agents (n8n workflows and Claude tasks) each belong to one. */
export const DEPARTMENTS = ["Lead Finder", "Sales Support", "Delivery", "Marketing", "Finance", "Maintenance"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const APPROVAL_GATES = ["spending", "first_contact", "contract", "goes_live", "goes_public", "other"] as const;
export type ApprovalGate = (typeof APPROVAL_GATES)[number];

export const CONTRACT_STATUSES = ["draft", "sent", "signed", "void"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

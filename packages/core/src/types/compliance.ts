/** Shared policy, pre-dial, and call audit contracts. */

export type CompliancePurpose = "service" | "promotion" | "loan_recovery" | "microfinance_recovery";

export interface CompliancePolicy {
  purpose: CompliancePurpose;
  defaultTimeZone: string;
  maxAttemptsPerDay: number;
  callerIdPrefix: string;
}

export interface CallingWindow {
  start: string;
  end: string;
}

export interface PreDialContact {
  phoneNumber: string;
  agentId: string;
  callerId: string;
  timeZone: string;
  at: Date;
  registry: "clear" | "blocked" | "unavailable";
}

export interface GateDecision {
  allowed: boolean;
  reason: string;
  decisionId?: string;
}

export type GateSource = "call_now" | "callback" | "dial_list";

export interface AuditFinding {
  code: "missing_ai_disclosure" | "missing_recording_disclosure" | "missing_opt_out" |
    "opt_out_unacknowledged" | "abusive_language" | "outcome_mismatch" | "missing_transcript";
  excerpt?: string;
}

export interface CallAudit {
  version: number;
  optedOut: boolean;
  findings: AuditFinding[];
}

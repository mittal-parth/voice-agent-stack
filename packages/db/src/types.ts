/** Data returned to the console and call workflow by the Supabase repository. */
import type { BillFields, CallbackStatus, ConfirmedCallback, DocumentStatus, FinishedCall, OutboundAttempt } from "@canopy/core";

export type OutboundReservation = OutboundAttempt & { earlyCallback?: FinishedCall };

export interface BridgeCallRequest extends OutboundAttempt {
  appVersion: number;
  callerId: string;
  dialBy: string;
  takeover?: boolean;
  keypad?: boolean;
  callbacks?: boolean;
  documents?: boolean;
  durationSeconds?: number;
  supervisorCallback?: Record<string, unknown>;
  callbackRevision?: string;
  agentCallback?: {
    id: string;
    phrase: ConfirmedCallback["phrase"];
    language: ConfirmedCallback["language"];
    slot: string;
    signature: string;
    line: string;
    offeredAt?: string;
    confirmed?: Record<string, unknown>;
  } | null;
  callbackContext?: {
    phrase: string;
    reason: string;
    language: ConfirmedCallback["language"];
    initialLanguage: "English" | "Hindi";
    opening: string;
  };
}

export interface BridgeCallJob {
  id: string;
  request: BridgeCallRequest;
}

export interface BridgeCallCompletion {
  request: BridgeCallRequest;
  call: FinishedCall;
}

export interface AgentOutboundConfig {
  appVersion: number;
  connectionId: string;
  agentPhoneNumber: string;
}

export interface ConsoleAgent {
  id: string;
  name: string;
  sarvam_agent_id: string;
  capabilities: Record<string, boolean>;
  outbound_config: AgentOutboundConfig | null;
}

export interface ConsoleCall {
  id: string;
  sarvam_call_id: string;
  sarvam_interaction_id: string | null;
  agent_id: string;
  phone_number: string;
  outcome: string;
  finished_at: string;
  transcript: { role?: string; en_text?: string; text?: string }[];
}

export interface QueuedCallback {
  id: string;
  phrase: string;
  scheduled_at: string;
  reason: string;
  language: ConfirmedCallback["language"];
  status: CallbackStatus;
  status_detail: string | null;
  calls: {
    agent_id: string;
    phone_number: string;
    sarvam_call_id: string;
    agents: { name: string };
  };
}

export type DialListStatus = "checking" | "blocked" | "preview" | "submitted" | "needs_review";

export interface DialListResult {
  phoneNumber: string;
  allowed: boolean;
  reason: string;
}

export interface DialList {
  id: string;
  name: string;
  campaign_id: string;
  cohort_id: string | null;
  status: DialListStatus;
  results: DialListResult[];
  created_at: string;
}

export interface AuditedCall {
  call_id: string;
  findings: import("@canopy/core").AuditFinding[];
  opted_out: boolean;
  calls: ConsoleCall & { agents: { name: string }; gate_decision: import("@canopy/core").GateDecision | null };
}

export interface RecordedGateDecision {
  id: string;
  phone_number: string;
  source: import("@canopy/core").GateSource;
  allowed: boolean;
  reason: string;
  evaluated_at: string;
  time_zone: string;
  caller_id: string;
  registry: import("@canopy/core").PreDialContact["registry"];
  policy: import("@canopy/core").CompliancePolicy;
  reserved: boolean;
  agents: { name: string };
}

export interface DocumentRecord {
  id: string;
  interaction_id: string;
  status: DocumentStatus;
  expires_at: string;
  created_at: string;
  uploaded_at: string | null;
  finished_at: string | null;
  provider_job_id: string | null;
  fields: BillFields | null;
  claim_id: string | null;
}

export type DocumentProgress =
  | { status: "processing"; jobId?: string }
  | { status: "ready"; fields: BillFields }
  | { status: "failed" };

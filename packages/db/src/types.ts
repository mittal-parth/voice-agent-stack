/** Data returned to the console and call workflow by the Supabase repository. */
import type { CallbackStatus, ConfirmedCallback, FinishedCall, OutboundAttempt } from "@canopy/core";

export type OutboundReservation = OutboundAttempt & { earlyCallback?: FinishedCall };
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
    agents: { name: string };
  };
}

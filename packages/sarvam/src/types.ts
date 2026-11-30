/** Request and response fields used by Canopy's Voice Agents integration. */
export interface VoiceAgentsConfig {
  apiKey: string;
  orgId: string;
  workspaceId: string;
  baseURL?: string;
}

type Variables = Record<string, unknown>;
type AgentOverrides = {
  initial_language_name?: string;
  initial_state_name?: string;
  initial_bot_message?: string;
};

export interface OutboundCall {
  app_config: {
    app_id: string;
    app_version: number;
    connection_config: { connection_id: string; agent_phone_number: string };
    agent_variables?: Variables;
    app_overrides?: AgentOverrides;
  };
  user_config: { user_phone_number: string };
  webhook_config?: { url: string; metadata?: Variables };
}

export interface CohortBatch {
  name: string;
  users: {
    user_phone_number: string;
    user_identifier?: string;
    app_variables?: Variables;
    app_overrides?: AgentOverrides;
  }[];
}

export interface Cohort {
  cohort_id: string;
  name: string;
  status: "processing" | "completed" | "failed";
  result?: { total_records: number; valid_records: number; rejected_records: number } | null;
}

export interface PageQuery {
  limit?: number;
  offset?: number;
}

export interface AnalyticsQuery extends PageQuery {
  start_datetime: string;
  end_datetime: string;
  filter_conditions?: string;
  include_transcript?: boolean;
}

export interface Page<Item> {
  items: Item[];
  total: number;
  limit: number;
  offset: number;
  next_page_uri?: string | null;
  prev_page_uri?: string | null;
}

export type CampaignStatus = "scheduled" | "active" | "paused" | "ended" | "cancelled";

export interface Campaign {
  campaign_id: string;
  name: string;
  status: CampaignStatus;
}

export interface Attempt {
  attempt_id: string;
  interaction_id?: string | null;
  connectivity_status: string;
}

export interface Interaction {
  interaction_id: string;
  duration_in_seconds: number | null;
  original_transcript?: unknown;
  translate_transcript?: unknown;
}

export interface SarvamModelsConfig<Task extends string> {
  apiKey: string;
  models: Readonly<Record<Task, string>>;
}

export interface SarvamOAuthState {
  state: string;
  redirectUrl: string;
  verifier?: string;
  registration?: import("@modelcontextprotocol/sdk/shared/auth.js").OAuthClientInformationMixed;
  tokens?: import("@modelcontextprotocol/sdk/shared/auth.js").OAuthTokens;
}

export interface SarvamMcpAgent {
  app_id: string;
  app_name: string;
  app_version: number;
}

/** Server-only client options for the asynchronous Document AI API. */
export interface SarvamDocumentConfig {
  apiKey: string;
  baseURL?: string;
}

export type SarvamDocumentJobStatus =
  | "pending" | "running" | "completed" | "partially_completed" | "failed" | "rejected";

/** Workspace-scoped transport for Sarvam's outbound, scheduling, and analytics APIs. */
import type {
  AnalyticsQuery, Attempt, Campaign, CampaignStatus, Cohort, CohortBatch, Interaction,
  OutboundCall, Page, PageQuery, VoiceAgentsConfig,
} from "./types";

/** Carries upstream status and retry timing without including customer data or credentials. */
export class SarvamApiError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null) {
    super(`Sarvam Voice Agents returned HTTP ${status}`);
    this.name = "SarvamApiError";
  }
}

/** Make authenticated requests within one Sarvam workspace. */
export function createVoiceAgentsClient(config: VoiceAgentsConfig) {
  const org = encodeURIComponent(config.orgId);
  const workspace = encodeURIComponent(config.workspaceId);
  const scope = `orgs/${org}/workspaces/${workspace}`;
  const campaigns = `/api/scheduling/v1/${scope}/campaigns`;
  const analytics = `/api/analytics/v1/${org}/${workspace}`;

  async function request<Result>(path: string, query?: object, body?: object): Promise<Result> {
    const url = new URL(path, config.baseURL ?? "https://apps.sarvam.ai");
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers = new Headers({ "X-API-Key": config.apiKey });
    if (body) headers.set("Content-Type", "application/json");

    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });

    // A timed-out write may have succeeded upstream. The caller must decide whether to retry.
    if (!response.ok) throw new SarvamApiError(response.status, response.headers.get("Retry-After"));
    return response.json() as Promise<Result>;
  }

  return {
    /** Start one attempt and return its ID for correlation with analytics. */
    createOutboundCall(call: OutboundCall) {
      return request<{ attempt_id: string }>(`/api/outbounds/v1/${scope}/outbounds`, undefined, call);
    },
    /** List campaigns configured for the workspace. */
    listCampaigns(query?: PageQuery & { campaign_status?: CampaignStatus; search?: string }) {
      return request<Page<Campaign>>(campaigns, query);
    },
    /** Queue a single batch of already-approved contacts. */
    streamCohort(campaignId: string, batch: CohortBatch) {
      return request<Cohort>(`${campaigns}/${encodeURIComponent(campaignId)}/cohorts/stream`, undefined, batch);
    },
    /** Check the processing status and counts for a queued cohort. */
    getCohort(campaignId: string, cohortId: string) {
      return request<Cohort>(`${campaigns}/${encodeURIComponent(campaignId)}/cohorts/${encodeURIComponent(cohortId)}`);
    },
    /** Read attempts, including calls that did not connect. */
    listAttempts(appId: string, query: Omit<AnalyticsQuery, "include_transcript">) {
      return request<Page<Attempt>>(`${analytics}/${encodeURIComponent(appId)}/attempts`, query);
    },
    /** Read connected conversations and optionally their transcripts. */
    listInteractions(appId: string, query: AnalyticsQuery) {
      return request<Page<Interaction>>(`${analytics}/${encodeURIComponent(appId)}/interactions`, query);
    },
  };
}

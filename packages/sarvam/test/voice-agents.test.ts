/** Exercise the client against mocked Sarvam HTTP endpoints. */
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { createVoiceAgentsClient } from "../src";
import type { CohortBatch, OutboundCall } from "../src";

const server = setupServer();
const client = createVoiceAgentsClient({ apiKey: "test-key", orgId: "test-org", workspaceId: "test-workspace" });
const scope = "orgs/test-org/workspaces/test-workspace";
const host = "https://apps.sarvam.ai";
const campaigns = `${host}/api/scheduling/v1/${scope}/campaigns`;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

it("submits one outbound attempt with the workspace API key", async () => {
  const call: OutboundCall = {
    app_config: {
      app_id: "example-agent",
      app_version: 1,
      connection_config: { connection_id: "example-connection", agent_phone_number: "+12025550124" },
    },
    user_config: { user_phone_number: "+12025550123" },
  };
  server.use(http.post(`${host}/api/outbounds/v1/${scope}/outbounds`, async ({ request }) => {
    expect(request.headers.get("X-API-Key")).toBe("test-key");
    expect(request.headers.get("Content-Type")).toBe("application/json");
    expect(await request.json()).toEqual(call);
    return HttpResponse.json({ attempt_id: "attempt-1" });
  }));
  await expect(client.createOutboundCall(call)).resolves.toEqual({ attempt_id: "attempt-1" });
});

it("lists campaigns and follows a cohort from processing to completion", async () => {
  const cohort = { cohort_id: "cohort-1", name: "Test batch", status: "processing" };
  const batch: CohortBatch = {
    name: cohort.name,
    users: [{ user_phone_number: "+12025550123", app_overrides: { initial_language_name: "Hindi" } }],
  };
  server.use(
    http.get(campaigns, ({ request }) => {
      expect(new URL(request.url).searchParams.get("campaign_status")).toBe("active");
      return HttpResponse.json({ items: [{ campaign_id: "campaign-1", name: "Test campaign", status: "active" }], total: 1, limit: 10, offset: 0 });
    }),
    http.post(`${campaigns}/campaign-1/cohorts/stream`, async ({ request }) => {
      expect(await request.json()).toEqual(batch);
      return HttpResponse.json(cohort);
    }),
    http.get(`${campaigns}/campaign-1/cohorts/cohort-1`, () =>
      HttpResponse.json({ ...cohort, status: "completed" })),
  );

  const list = await client.listCampaigns({ campaign_status: "active" });
  const queued = await client.streamCohort(list.items[0].campaign_id, batch);
  expect(queued.status).toBe("processing");
  await expect(client.getCohort("campaign-1", queued.cohort_id)).resolves.toMatchObject({ status: "completed" });
});

it("encodes analytics time zones and exposes rate-limit retry timing", async () => {
  const analytics = `${host}/api/analytics/v1/test-org/test-workspace/example-agent`;
  const query = {
    start_datetime: "2026-01-01T00:00:00+05:30",
    end_datetime: "2026-01-02T00:00:00+05:30",
  };
  server.use(
    http.get(`${analytics}/attempts`, () => new HttpResponse(null, {
      status: 429,
      headers: { "Retry-After": "60" },
    })),
    http.get(`${analytics}/interactions`, ({ request }) => {
      const url = new URL(request.url);
      expect(url.searchParams.get("start_datetime")).toBe(query.start_datetime);
      expect(url.searchParams.get("end_datetime")).toBe(query.end_datetime);
      expect(url.searchParams.get("include_transcript")).toBe("true");
      return HttpResponse.json({ items: [], total: 0, limit: 20, offset: 0 });
    }),
  );

  await expect(client.listAttempts("example-agent", query)).rejects.toMatchObject({
    name: "SarvamApiError",
    status: 429,
    retryAfter: "60",
  });
  await expect(client.listInteractions("example-agent", { ...query, include_transcript: true }))
    .resolves.toMatchObject({ items: [] });
});

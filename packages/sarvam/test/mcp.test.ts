/** Verify registration, PKCE exchange and token refresh against the MCP protocol. */
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it } from "vitest";
import { authorizeSarvam, listMcpAgents } from "../src/mcp";
import type { SarvamOAuthState } from "../src/types";

const host = "https://mcp.sarvam.ai";
const issuer = `${host}/voice-agents`;
const resourceMetadata = `${host}/.well-known/oauth-protected-resource/voice-agents`;
const fakeAgent = { app_id: "example-agent", app_name: "Example agent", app_version: 2 };
let verifier: string | null = null;

const server = setupServer(
  http.get(issuer, () => new HttpResponse(null, { status: 405 })),
  http.get(resourceMetadata, () => HttpResponse.json({
    resource: issuer, authorization_servers: [issuer],
  })),
  http.get(`${host}/.well-known/oauth-authorization-server/voice-agents`, () => HttpResponse.json({
    issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`, response_types_supported: ["code"],
    code_challenge_methods_supported: ["S256"], grant_types_supported: ["authorization_code", "refresh_token"],
  })),
  http.post(`${issuer}/register`, async ({ request }) => HttpResponse.json({
    ...await request.json() as object, client_id: "test-client",
  }, { status: 201 })),
  http.post(`${issuer}/token`, async ({ request }) => {
    const form = new URLSearchParams(await request.text());
    if (form.get("grant_type") === "authorization_code") {
      expect(form.get("code")).toBe("test-code");
      verifier = form.get("code_verifier");
      return HttpResponse.json({ access_token: "expired-token", refresh_token: "test-refresh", token_type: "Bearer" });
    }
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(form.get("refresh_token")).toBe("test-refresh");
    return HttpResponse.json({ access_token: "fresh-token", token_type: "Bearer" });
  }),
  http.post(issuer, async ({ request }) => {
    if (request.headers.get("authorization") !== "Bearer fresh-token") {
      return new HttpResponse(null, { status: 401, headers: {
        "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadata}", error="invalid_token"`,
      } });
    }
    const body = await request.json() as { id?: number; method: string; params?: { protocolVersion?: string } };
    if (body.method === "initialize") {
      return HttpResponse.json({ jsonrpc: "2.0", id: body.id, result: {
        protocolVersion: body.params?.protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: "Sarvam fixture", version: "1.0.0" },
      } });
    }
    if (body.method === "notifications/initialized") return new HttpResponse(null, { status: 202 });
    if (body.method !== "tools/call") return new HttpResponse(null, { status: 404 });
    return HttpResponse.json({ jsonrpc: "2.0", id: body.id, result: {
      content: [{ type: "text", text: JSON.stringify({ items: [fakeAgent] }) }],
    } });
  }),
);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

it("registers, exchanges a code with the verifier, refreshes, and lists agents", async () => {
  const state: SarvamOAuthState = {
    state: "one-time-state", redirectUrl: "http://127.0.0.1:3100/api/sarvam/callback",
  };
  const start = await authorizeSarvam(state);
  expect(start.result).toBe("REDIRECT");
  expect(start.url?.searchParams.get("state")).toBe(state.state);
  expect(start.url?.searchParams.get("code_challenge_method")).toBe("S256");
  expect(state.registration?.client_id).toBe("test-client");

  const finish = await authorizeSarvam(state, "test-code");
  expect(finish.result).toBe("AUTHORIZED");
  expect(verifier).toBe(state.verifier);
  expect(state.tokens?.access_token).toBe("expired-token");

  await expect(listMcpAgents(state)).resolves.toEqual([fakeAgent]);
  expect(state.tokens).toMatchObject({ access_token: "fresh-token", refresh_token: "test-refresh" });
});

/** Connect to Sarvam's MCP server and finish its browser OAuth flow. */
import { auth, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { SarvamMcpAgent, SarvamOAuthState } from "./types";

const endpoint = new URL("https://mcp.sarvam.ai/voice-agents");
const resourceMetadataUrl = new URL("https://mcp.sarvam.ai/.well-known/oauth-protected-resource/voice-agents");

/** Keep client registration, verifiers and tokens scoped to one OAuth connection. */
function oauthProvider(connection: SarvamOAuthState) {
  let authorizationUrl: URL | undefined;
  const provider: OAuthClientProvider = {
    redirectUrl: connection.redirectUrl,
    clientMetadata: {
      client_name: "Harbor",
      redirect_uris: [connection.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    state: () => connection.state,
    clientInformation: () => connection.registration,
    saveClientInformation: (info) => { connection.registration = info; },
    tokens: () => connection.tokens,
    saveTokens: (tokens) => {
      connection.tokens = { ...tokens, refresh_token: tokens.refresh_token ?? connection.tokens?.refresh_token };
    },
    redirectToAuthorization: (url) => { authorizationUrl = url; },
    saveCodeVerifier: (verifier) => { connection.verifier = verifier; },
    codeVerifier: () => {
      if (!connection.verifier) throw new Error("The Sarvam OAuth verifier is missing");
      return connection.verifier;
    },
  };
  return { provider, authorizationUrl: () => authorizationUrl };
}

/** Register a client and prepare the PKCE or code exchange request. */
export async function authorizeSarvam(connection: SarvamOAuthState, authorizationCode?: string) {
  const oauth = oauthProvider(connection);
  const result = await auth(oauth.provider, {
    serverUrl: endpoint, resourceMetadataUrl, authorizationCode,
  });
  return { result, url: oauth.authorizationUrl() };
}

/** Run one or more approved MCP operations against a supervisor's connection. */
async function withMcpClient<Result>(connection: SarvamOAuthState, run: (client: Client) => Promise<Result>) {
  const client = new Client({ name: "Harbor", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(endpoint, { authProvider: oauthProvider(connection).provider });
  try {
    await client.connect(transport);
    return await run(client);
  } finally {
    await client.close();
  }
}

/** Read a tool response in the structured or text format used by the Sarvam server. */
async function callSarvamTool(client: Client, name: string, input: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: input });
  if (result.isError) throw new Error("Sarvam MCP rejected the operation");
  const content = Array.isArray(result.content) ? result.content.find((item) => item.type === "text") : undefined;
  const data = result.structuredContent ?? (content?.type === "text" ? JSON.parse(content.text) : undefined);
  if (!data || typeof data !== "object") throw new Error("Sarvam MCP returned an unexpected response");
  return data;
}

/** List the connected workspace's agents using the stored OAuth connection. */
export async function listMcpAgents(connection: SarvamOAuthState): Promise<SarvamMcpAgent[]> {
  return withMcpClient(connection, async (client) => {
    const data = await callSarvamTool(client, "agents", { operation: "list", params: { limit: 50 } });
    if (!Array.isArray(data.items)) throw new Error("Sarvam MCP returned an unexpected list");
    return data.items.filter((item: Partial<SarvamMcpAgent>) =>
      typeof item.app_id === "string" && typeof item.app_name === "string" && Number.isInteger(item.app_version));
  });
}

/** Create a new Sarvam draft from the workspace's default voice template. */
export async function createMcpAgent(connection: SarvamOAuthState, name: string) {
  return withMcpClient(connection, async (client) => {
    const data = await callSarvamTool(client, "configure_agent", { name, template: "single" });
    if (typeof data.id !== "string") throw new Error("Sarvam MCP did not return a draft agent ID");
    return data.id;
  });
}

/** Install a track's provider patch and enable its existing tools on the draft. */
export async function installMcpCapability(
  connection: SarvamOAuthState,
  agentId: string,
  tools: readonly string[],
  draftPatch?: Record<string, unknown>,
) {
  return withMcpClient(connection, async (client) => {
    if (draftPatch) {
      const data = await callSarvamTool(client, "configure_agent", { agent_id: agentId, config: draftPatch });
      if (data.not_applied?.length) throw new Error("Sarvam MCP did not apply the full draft patch");
    }
    if (tools.length) {
      await callSarvamTool(client, "agents", { id: agentId, operation: "set_tools", params: { enable: tools } });
    }
  });
}

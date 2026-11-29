/** Assemble Canopy's server-side data and provider clients. */
import { createCanopyRepository } from "@canopy/db";
import { createVoiceAgentsClient } from "@canopy/sarvam";

export function repository() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  return url && key ? createCanopyRepository(url, key) : null;
}

export function voiceAgents() {
  const apiKey = process.env.SARVAM_API_KEY;
  const orgId = process.env.SARVAM_ORG_ID;
  const workspaceId = process.env.SARVAM_WORKSPACE_ID;
  const testOrigin = process.env.NODE_ENV === "development" && process.env.CANOPY_TEST_SARVAM_ORIGIN;
  const localTest = testOrigin && /^http:\/\/127\.0\.0\.1:\d+$/.test(testOrigin);
  const config = localTest ? {
    baseURL: testOrigin, apiKey: "local-test-key", orgId: "test-org", workspaceId: "test-workspace",
  } : apiKey && orgId && workspaceId ? { apiKey, orgId, workspaceId } : null;
  return config ? createVoiceAgentsClient(config) : null;
}

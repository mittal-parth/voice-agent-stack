/** Run console login checks through the development server. */
import { defineConfig, devices } from "@playwright/test";

const port = process.env.CANOPY_E2E_WEB_PORT ?? "3100";
const origin = `http://127.0.0.1:${port}`;
const local = /^http:\/\/127\.0\.0\.1:/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
const bridge = process.env.CANOPY_E2E_BRIDGE === "1";

export default defineConfig({
  testDir: "./e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: origin,
  },
  webServer: {
    command: `pnpm dev --hostname 127.0.0.1 --port ${port}`,
    url: `${origin}/sign-in`,
    reuseExistingServer: false,
    env: local ? {
      CANOPY_TOOL_SECRET: "local-tool-fixture-secret",
      CANOPY_CALLBACK_CRON_SECRET: "local-cron-fixture-secret",
      CANOPY_PUBLIC_URL: origin,
      CANOPY_DOCUMENT_UPLOAD_SECRET: "local-upload-fixture-secret",
      CANOPY_DOCUMENT_CRON_SECRET: "local-document-cron-fixture-secret",
      CANOPY_TEST_DOCUMENT_ORIGIN: "http://127.0.0.1:3104",
      CANOPY_TEST_SARVAM_ORIGIN: "http://127.0.0.1:3103",
      CANOPY_TEST_COMPLIANCE_TIME: `${new Date().toISOString().slice(0, 10)}T06:30:00.000Z`,
      CANOPY_BRIDGE_SECRET: bridge ? "local-bridge-fixture-secret" : "",
      CANOPY_BRIDGE_CALLER_ID: bridge ? "+12025550124" : "",
      ...(bridge ? {
        LIVEKIT_URL: "http://127.0.0.1:3105", LIVEKIT_API_KEY: "local-livekit-fixture",
        LIVEKIT_API_SECRET: "local-livekit-fixture-secret-only",
      } : {}),
    } : undefined,
    timeout: 60_000,
  },
});

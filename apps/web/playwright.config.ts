/** Run console login checks through the development server. */
import { defineConfig, devices } from "@playwright/test";

const local = /^http:\/\/127\.0\.0\.1:/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");

export default defineConfig({
  testDir: "./e2e",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: "http://127.0.0.1:3100",
  },
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/sign-in",
    reuseExistingServer: false,
    env: local ? {
      CANOPY_TOOL_SECRET: "local-tool-fixture-secret",
      CANOPY_CALLBACK_CRON_SECRET: "local-cron-fixture-secret",
      CANOPY_PUBLIC_URL: "http://127.0.0.1:3100",
      CANOPY_TEST_SARVAM_ORIGIN: "http://127.0.0.1:3103",
      CANOPY_TEST_COMPLIANCE_TIME: `${new Date().toISOString().slice(0, 10)}T06:30:00.000Z`,
    } : undefined,
    timeout: 60_000,
  },
});

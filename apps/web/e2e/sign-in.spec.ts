/** Exercise the console gate and the development password session in a browser. */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";

test("redirects guests to sign-in", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in to your workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("sign-in.png") });
});

test("signs in with a development account and closes the console on sign-out", async ({ page }) => {
  let email = process.env.BINDU_DEV_EMAIL;
  let password = process.env.BINDU_DEV_PASS;
  const authUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const localAuth = authUrl && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(authUrl).hostname);
  const admin = localAuth && serviceKey ? createClient(authUrl, serviceKey).auth.admin : null;
  let testUserId: string | undefined;

  if ((!email || !password) && admin) {
    email = `canopy-${randomUUID()}@example.com`;
    password = randomUUID();
    const { data, error } = await admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    testUserId = data.user?.id;
  }

  if (!email || !password) {
    throw new Error("Set the dev account credentials or provide a local Supabase service key.");
  }

  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/3100\/$/);
    await expect(page.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();

    await page.reload();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
  } finally {
    if (testUserId) {
      const result = await admin?.deleteUser(testUserId);
      if (result?.error) throw result.error;
    }
  }
});

test("links an agent, places one mocked call, and displays its verified callback", async ({ page, request }, testInfo) => {
  const authUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const local = authUrl?.startsWith("http://127.0.0.1:") === true;
  test.skip(!local, "The call-flow test needs a disposable local Supabase database.");
  if (!authUrl || !serviceKey || !process.env.SUPABASE_SECRET_KEY) {
    throw new Error("Local Supabase keys are required for the call-flow test.");
  }
  const admin = createClient(authUrl, serviceKey).auth.admin;
  const email = `canopy-call-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data, error } = await admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error("Unable to provision a local supervisor");

  const agentId = `test-${randomUUID()}`;
  const agentName = `Canopy fixture agent ${agentId.slice(-8)}`;
  const attemptId = randomUUID();
  const caller = "+12025550123";
  const payload = { app_id: agentId, attempt_id: attemptId, status: "connected", duration: 3,
    interaction_transcript: [{ role: "user", en_text: "I can hear you clearly." }] };
  let earlyStatus: number | undefined;
  let submitted: { webhook_config?: { url?: string }; user_config?: { user_phone_number?: string } } | null = null;
  const mock = createServer(async (incoming, outgoing) => {
    if (incoming.method !== "POST" || !incoming.url?.endsWith("/outbounds")) {
      outgoing.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    submitted = JSON.parse(Buffer.concat(chunks).toString());
    const earlyUrl = submitted?.webhook_config?.url;
    if (earlyUrl) earlyStatus = (await request.post(earlyUrl, { data: payload })).status();
    outgoing.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ attempt_id: attemptId }));
  });
  await new Promise<void>((resolve, reject) => {
    mock.once("error", reject);
    mock.listen(3103, "127.0.0.1", resolve);
  });

  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("link", { name: "Agents", exact: true }).click();
    await page.getByLabel("Agent name").fill(agentName);
    await page.getByLabel("Sarvam agent ID").fill(agentId);
    await page.getByLabel("Committed version").fill("2");
    await page.getByLabel("Outbound connection ID").fill("fixture-connection");
    await page.getByLabel("Caller ID").fill("+12025550124");
    await page.getByRole("button", { name: "Link agent" }).click();
    await expect(page.getByText("Agent linked.")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const viewport = page.viewportSize();
    if (viewport) await page.setViewportSize({ ...viewport, height: 1020 });
    await page.screenshot({ path: testInfo.outputPath("agents.png"), mask: [page.locator(".account span")], maskColor: "#fff" });
    if (viewport) await page.setViewportSize(viewport);

    await page.getByRole("link", { name: "Overview" }).click();
    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: agentName });
    await page.getByLabel("Phone number").fill(caller);
    await page.getByRole("button", { name: "Call now" }).click();
    await expect(page.getByText(/Call queued/)).toBeVisible();
    expect(submitted).toMatchObject({ user_config: { user_phone_number: caller } });
    const callback = (submitted as { webhook_config?: { url?: string } } | null)?.webhook_config?.url;
    if (!callback) throw new Error("Sarvam did not receive a callback URL");

    expect(earlyStatus).toBe(202);
    expect((await request.post("/api/webhooks/sarvam", { data: payload })).status()).toBe(401);
    expect((await request.post("/api/tools/unknown", { data: {} })).status()).toBe(401);
    expect((await request.post("/api/tools/unknown", {
      data: {}, headers: { Authorization: "Bearer local-tool-fixture-secret" },
    })).status()).toBe(404);
    expect((await request.post(callback, { data: { ...payload, attempt_id: "unrelated" } })).status()).toBe(401);
    expect((await request.post(callback, { data: payload })).status()).toBe(204);
    expect((await request.post(callback, { data: payload })).status()).toBe(204);

    const db = createClient(authUrl, process.env.SUPABASE_SECRET_KEY);
    const written = await db.from("calls").select("id", { count: "exact", head: true }).eq("sarvam_call_id", attemptId);
    expect(written.error).toBeNull();
    expect(written.count).toBe(1);
    await page.reload();
    await expect(page.getByRole("link", { name: caller, exact: true }).first()).toBeVisible();
    await expect(page.getByText("I can hear you clearly.")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.screenshot({ path: testInfo.outputPath("call-overview.png"), fullPage: true, mask: [page.locator(".account span")], maskColor: "#fff" });

    await page.getByRole("link", { name: "Component gallery" }).click();
    await expect(page.getByRole("heading", { name: "Component gallery" })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("component-gallery.png"), fullPage: true, mask: [page.locator(".account span")], maskColor: "#fff" });
  } finally {
    mock.close();
    await admin.deleteUser(data.user.id);
  }
});

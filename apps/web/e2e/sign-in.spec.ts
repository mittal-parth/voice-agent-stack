/** Exercise the console gate and the development password session in a browser. */
import { randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { CohortBatch, OutboundCall } from "@canopy/sarvam";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";

test("redirects guests to sign-in", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in to your workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await expect(page).toHaveTitle("Harbor");
  for (const asset of ["wave.png", "coast.png", "google-sign-in.png"]) {
    const response = await page.request.get(`/art/${asset}`);
    expect(response.headers()["content-type"]).toMatch(/^image\//);
  }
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
    await expect(page).toHaveURL("/");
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

test("links an agent, records a verified call, and dispatches its confirmed callback", async ({ page, request }, testInfo) => {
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
  const agentName = `Harbor fixture agent ${agentId.slice(-8)}`;
  const attemptId = randomUUID();
  const followUpAttemptId = randomUUID();
  const originalPhrase = "parso shaam";
  const originalReason = "Review the repayment options";
  const fixtureSuffix = randomInt(1_000).toString().padStart(3, "0");
  const caller = `+447700900${fixtureSuffix}`;
  const optedOutCaller = `+1202555${fixtureSuffix}0`;
  const allowedCohortCaller = `+1202555${fixtureSuffix}1`;
  const optOutAttempt = randomUUID();
  let confirmedVariables: Record<string, unknown> = {};
  const payload = { app_id: agentId, attempt_id: attemptId, status: "connected", duration: 3,
    interaction_transcript: [{ role: "user", en_text: "I can hear you clearly." }] };
  let earlyStatus: number | undefined;
  const submitted: OutboundCall[] = [];
  const cohorts: CohortBatch[] = [];
  const mock = createServer(async (incoming, outgoing) => {
    const cohortPath = incoming.url?.endsWith("/campaigns/fixture-campaign/cohorts/stream");
    if (incoming.method !== "POST" || (!incoming.url?.endsWith("/outbounds") && !cohortPath)) {
      outgoing.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (cohortPath) {
      cohorts.push(body);
      outgoing.writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ cohort_id: "fixture-cohort", status: "processing" }));
      return;
    }
    const outbound: OutboundCall = body;
    submitted.push(outbound);
    const earlyUrl = outbound.webhook_config?.url;
    const isFollowUp = !!outbound.app_config.agent_variables;
    const optedOutCall = outbound.user_config.user_phone_number === optedOutCaller;
    if (!isFollowUp && !optedOutCall && earlyUrl) {
      earlyStatus = (await request.post(earlyUrl, {
        data: { ...payload, final_agent_variables: confirmedVariables },
      })).status();
    }
    outgoing.writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ attempt_id: optedOutCall ? optOutAttempt : isFollowUp ? followUpAttemptId : attemptId }));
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
    const setup = page.getByRole("button", { name: "Sarvam setup" });
    await setup.click();
    await expect(page.getByRole("dialog", { name: "Sarvam setup" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(setup).toBeFocused();
    const link = page.getByRole("button", { name: "Link an agent" });
    await link.click();
    const linkDialog = page.getByRole("dialog", { name: "Link an agent" });
    await linkDialog.getByLabel("Agent name").fill(agentName);
    await linkDialog.getByLabel("Sarvam agent ID").fill(agentId);
    await linkDialog.getByLabel("Committed version").fill("2");
    await linkDialog.getByLabel("Outbound connection ID").fill("fixture-connection");
    await linkDialog.getByLabel("Caller ID").fill("+12025550124");
    await linkDialog.getByRole("button", { name: "Link agent", exact: true }).click();
    await expect(page.getByText("Agent linked.")).toBeVisible();
    await expect(linkDialog).toBeHidden();
    const agentCard = page.getByRole("article", { name: agentName });
    const agentRow = agentCard.locator("summary").first();
    const keypad = agentCard.getByRole("checkbox", { name: "Keypad input" });
    await expect(keypad).toBeHidden();
    await agentRow.click();
    await keypad.check();
    await agentCard.getByRole("button", { name: "Save capabilities" }).click();
    await expect(page.getByText("Capability selection saved.")).toBeVisible();
    if (!await keypad.isVisible()) await agentRow.click();
    await expect(keypad).toBeChecked();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const viewport = page.viewportSize();
    if (viewport) await page.setViewportSize({ ...viewport, height: 1020 });
    await page.screenshot({ path: testInfo.outputPath("agents.png"), mask: [page.locator(".account span")], maskColor: "#fff" });
    if (viewport) await page.setViewportSize(viewport);

    const tool = await request.post("/api/tools/propose_callback", {
      data: { phrase: originalPhrase, language: "hinglish" },
      headers: { Authorization: "Bearer local-tool-fixture-secret" },
    });
    expect(tool.ok()).toBe(true);
    const proposal = await tool.json();
    expect(proposal).toMatchObject({
      status: "proposed",
      slot: expect.stringMatching(/T12:30:00\.000Z$/),
      line: expect.stringContaining("6:00"),
    });
    confirmedVariables = {
      callback_requested: true,
      callback_phrase: originalPhrase,
      callback_reason: originalReason,
      callback_slot: proposal.slot,
      callback_proposal: proposal.proposal,
      language: "hinglish",
    };

    await page.getByRole("link", { name: "Overview" }).click();
    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: agentName });
    await page.getByLabel("Phone number").fill(caller);
    await page.getByRole("button", { name: "Call now" }).click();
    await expect(page.getByText(/Call queued/)).toBeVisible();
    expect(submitted).toHaveLength(1);
    expect(submitted[0]).toMatchObject({ user_config: { user_phone_number: caller } });
    const callback = submitted[0]?.webhook_config?.url;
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
    const written = await db.from("calls").select("id", { count: "exact" }).eq("sarvam_call_id", attemptId);
    expect(written.error).toBeNull();
    expect(written.count).toBe(1);
    await page.reload();
    await page.locator(`a[href="/?call=${written.data?.[0]?.id}"]`).click();
    await expect(page.getByText("I can hear you clearly.")).toBeVisible();
    await expect(async () => {
      await expect(page).toHaveTitle("Harbor");
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }).toPass({ timeout: 10_000 });

    await page.screenshot({ path: testInfo.outputPath("call-overview.png"), fullPage: true, mask: [page.locator(".account span")], maskColor: "#fff" });

    await page.getByRole("link", { name: "Callbacks", exact: true }).click();
    const queue = page.getByRole("region", { name: "Callback queue" });
    const queueRow = queue.getByRole("row").filter({ hasText: agentName }).filter({ hasText: originalPhrase });
    await queue.focus();
    await expect(queue).toBeFocused();
    await queue.blur();
    await expect(queueRow).toHaveCount(1);
    await expect(queueRow.getByText(originalReason, { exact: true })).toBeVisible();
    await expect(queueRow.getByText("Queued", { exact: true })).toBeVisible();
    const scheduledAt = await queueRow.locator("time").getAttribute("datetime");
    expect(Date.parse(scheduledAt ?? "")).toBe(Date.parse(proposal.slot));
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("callback-queue.png"), fullPage: true, mask: [page.locator(".account span")], maskColor: "#fff" });
    const cronAuth = { headers: { Authorization: "Bearer local-cron-fixture-secret" } };
    expect((await request.post("/api/cron/callbacks")).status()).toBe(401);
    const beforeDue = await request.post("/api/cron/callbacks", cronAuth);
    expect(beforeDue.ok()).toBe(true);
    expect(await beforeDue.json()).toEqual({ due: 0, sent: 0 });
    expect(submitted).toHaveLength(1);

    // Bring this fixture's scheduled time forward after asserting the exact proposed slot.
    const source = await db.from("calls").select("id").eq("sarvam_call_id", attemptId).single();
    expect(source.error).toBeNull();
    if (!source.data) throw new Error("The source call was not saved");
    const makeDue = await db.from("callbacks").update({ scheduled_at: new Date(Date.now() - 1_000).toISOString() })
      .eq("source_call_id", source.data.id).select("id").single();
    expect(makeDue.error).toBeNull();

    const ticks = await Promise.all([
      request.post("/api/cron/callbacks", cronAuth),
      request.post("/api/cron/callbacks", cronAuth),
    ]);
    expect(ticks.every((tick) => tick.ok())).toBe(true);
    const sent = await Promise.all(ticks.map((tick) => tick.json()));
    expect(sent.reduce((total, result) => total + result.sent, 0)).toBe(1);
    expect(submitted).toHaveLength(2);
    expect(submitted[1]).toMatchObject({
      app_config: {
        app_id: agentId,
        agent_variables: { callback_phrase: originalPhrase, callback_reason: originalReason, language: "hinglish" },
        app_overrides: { initial_language_name: "Hindi", initial_bot_message: expect.stringContaining("callback") },
      },
      user_config: { user_phone_number: caller },
    });
    const followUp = submitted[1]?.webhook_config?.url;
    if (!followUp) throw new Error("Sarvam did not receive a follow-up webhook URL");
    expect((await request.post(followUp, {
      data: { ...payload, attempt_id: followUpAttemptId },
    })).status()).toBe(204);
    await page.reload();
    await expect(queueRow.getByText("Sent to Sarvam", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "Overview" }).click();
    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: agentName });
    await page.getByLabel("Phone number").fill(optedOutCaller);
    await page.getByRole("button", { name: "Call now" }).click();
    await expect(page.getByText(/Call queued/)).toBeVisible();
    const optOutWebhook = submitted[2]?.webhook_config?.url;
    if (!optOutWebhook) throw new Error("Sarvam did not receive an opt-out test webhook URL");
    const optOutPayload = {
      ...payload, attempt_id: optOutAttempt,
      interaction_transcript: [
        { role: "agent", en_text: "Hello, what can I help with?" },
        { role: "user", text: "mujhe call mat karna" },
      ],
    };
    expect((await request.post(optOutWebhook, { data: optOutPayload })).status()).toBe(204);
    expect((await request.post(optOutWebhook, { data: optOutPayload })).status()).toBe(204);

    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: agentName });
    await page.getByLabel("Phone number").fill(optedOutCaller);
    await page.getByRole("button", { name: "Call now" }).click();
    await expect(page.getByText("The contact is blocked by the pre-dial gate.")).toBeVisible();
    expect(submitted).toHaveLength(3);

    await page.getByRole("link", { name: "Compliance", exact: true }).click();
    const inbox = page.getByRole("region", { name: "Flagged calls" });
    await inbox.getByRole("link", { name: optedOutCaller }).click();
    await expect(page.getByText("Added to the suppression list.")).toBeVisible();
    await expect(page.getByText("AI disclosure missing")).toBeVisible();
    const transcript = page.getByText("mujhe call mat karna", { exact: true }).last();
    await expect(transcript).toBeHidden();
    await page.getByText("Call transcript", { exact: true }).click();
    await expect(transcript).toBeVisible();
    await page.getByText("Call transcript", { exact: true }).click();
    const prior = page.getByRole("region", { name: "Pre-dial decisions" });
    await expect(prior.getByRole("row").filter({ hasText: optedOutCaller })
      .getByText("Caller opted out of future calls")).toBeVisible();

    const evidenceUrl = await page.getByRole("link", { name: "Export evidence JSON" }).getAttribute("href");
    if (!evidenceUrl) throw new Error("Call evidence did not have an export URL");
    const evidence = await page.request.get(evidenceUrl);
    expect(evidence.ok()).toBe(true);
    expect(evidence.headers()).toMatchObject({ "cache-control": "private, no-store" });
    expect(await evidence.json()).toMatchObject({
      sarvam_call_id: optOutAttempt,
      call_audits: { opted_out: true },
      gate_decision: { allowed: true, decisionId: expect.any(String) },
      pre_dial_evidence: { allowed: true, time_zone: "Asia/Kolkata" },
      takeover_segments: [],
    });

    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("compliance-inbox.png"), fullPage: true,
      mask: [page.locator(".account span")], maskColor: "#fff" });

    await page.getByRole("main").getByRole("link", { name: "Dial lists", exact: true }).click();
    const listName = `Harbor contacts ${fixtureSuffix}`;
    await page.getByLabel("List name").fill(listName);
    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: agentName });
    await page.getByLabel("Campaign ID").fill("fixture-campaign");
    await page.getByLabel("Contact CSV").setInputFiles({
      name: "fixture.csv", mimeType: "text/csv", buffer: Buffer.from(
        `phone_number,time_zone
+12025550129,Asia/Kolkata
+12025550128,America/Los_Angeles
${optedOutCaller},
${allowedCohortCaller},
`,
      ),
    });
    await page.getByRole("button", { name: "Check and submit contacts" }).click();
    const checked = page.getByRole("region", { name: "Contact decisions" });
    await expect(checked.getByText("Blocked by the contact preference registry")).toBeVisible();
    await expect(checked.getByText(/Outside calling window/)).toBeVisible();
    await expect(checked.getByText("Caller opted out of future calls")).toBeVisible();
    await expect(checked.getByRole("row").filter({ hasText: allowedCohortCaller }).getByText("Allowed")).toBeVisible();
    expect(cohorts).toEqual([{ name: listName, users: [{ user_phone_number: allowedCohortCaller }] }]);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.screenshot({ path: testInfo.outputPath("compliance-dial-list.png"), fullPage: true,
      mask: [page.locator(".account span")], maskColor: "#fff" });

    await page.getByRole("navigation", { name: "Console" }).getByRole("link", { name: "Compliance" }).click();
    await page.getByRole("button", { name: "Save calling policy" }).click();
    await expect(page.getByText("Calling policy saved.")).toBeVisible();

    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("navigation", { name: "Console" })).toBeHidden();
    await page.reload();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await expect(page.getByRole("navigation", { name: "Console" })).toBeVisible();
  } finally {
    mock.close();
    await admin.deleteUser(data.user.id);
  }
});

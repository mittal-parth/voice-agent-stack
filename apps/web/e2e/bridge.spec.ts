/** Exercise the existing Call now action through the bridge completion endpoint. */
import { randomInt, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

test("gates bridge calls and stores one immutable record across completion retries", async ({ page, request }) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  test.skip(process.env.CANOPY_E2E_BRIDGE !== "1" || !url?.startsWith("http://127.0.0.1:"),
    "Enable the bridge fixture against a disposable local Supabase database.");
  if (!url || !serviceKey) throw new Error("Local Supabase service key is required.");
  const db = createClient(url, serviceKey);
  const email = `bridge-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data: { user }, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !user) throw new Error("Could not provision the supervisor fixture.");

  const sarvamAgentId = `bridge-fixture-${randomUUID()}`;
  const phone = "+447700900" + String(randomInt(1000)).padStart(3, "0");
  const headers = { Authorization: "Bearer local-bridge-fixture-secret" };
  const endpoint = "/api/bridge/calls";
  try {
    const agent = await db.from("agents").insert({
      sarvam_agent_id: sarvamAgentId, name: sarvamAgentId,
      capabilities: { keypad: true },
      outbound_config: { appVersion: 2, connectionId: "unused-native-link", agentPhoneNumber: "+12025550125" },
    }).select("id").single();
    expect(agent.error).toBeNull();
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: sarvamAgentId });
    await page.getByLabel("Phone number").fill("+12025550129");
    await page.getByRole("button", { name: "Call now" }).click();
    await expect(page.getByText("The contact is blocked by the pre-dial gate.")).toBeVisible();
    expect((await request.post(endpoint, { headers })).status()).toBe(204);

    await page.getByRole("combobox", { name: "Agent", exact: true }).selectOption({ label: sarvamAgentId });
    await page.getByLabel("Phone number").fill(phone);
    await page.getByRole("button", { name: "Call now" }).click();
    await expect(page.getByText(/Call queued/)).toBeVisible();
    expect((await request.post(endpoint)).status()).toBe(401);
    expect((await request.get("/api/bridge/live")).status()).toBe(401);
    const claims = await Promise.all([request.post(endpoint, { headers }), request.post(endpoint, { headers })]);
    expect(claims.map((claim) => claim.status()).sort()).toEqual([200, 204]);
    const job = await claims.find((claim) => claim.ok() && claim.status() === 200)!.json();
    expect(job.request).toMatchObject({
      sarvamAgentId, appVersion: 2, phoneNumber: phone, callerId: "+12025550124", keypad: true,
      gateDecision: { allowed: true, decisionId: expect.any(String) },
    });
    const decision = await db.from("compliance_decisions").select("allowed,caller_id,source")
      .eq("id", job.request.gateDecision.decisionId).single();
    expect(decision.data).toEqual({ allowed: true, caller_id: "+12025550124", source: "call_now" });
    const toolHeaders = { Authorization: "Bearer local-tool-fixture-secret" };
    const pinTool = "/api/tools/check_pin";
    const workerKeypad = `/api/bridge/keypad?call=${job.id}`;
    expect((await request.post(pinTool, { data: { call_id: job.id } })).status()).toBe(401);
    expect((await request.get(workerKeypad)).status()).toBe(401);
    expect((await request.post(pinTool, { headers: toolHeaders, data: { call_id: job.id, pin: "0000" } })).status()).toBe(400);
    const toolRequest = request.post(pinTool, { headers: toolHeaders, data: { call_id: job.id } });
    let keypadCommand: { id: string; tool: string; language: string } | undefined;
    await expect.poll(async () => {
      const response = await request.get(workerKeypad, { headers });
      if (response.status() === 200) keypadCommand = await response.json();
      return response.status();
    }).toBe(200);
    expect(keypadCommand).toMatchObject({ tool: "check_pin", language: "en" });
    expect((await request.get(workerKeypad, { headers })).status()).toBe(204);
    const keypadResult = `${workerKeypad}&id=${keypadCommand?.id}`;
    expect((await request.put(keypadResult, { headers, data: { ok: true, pin: "0000" } })).status()).toBe(400);
    expect((await request.put(keypadResult, { headers, data: { ok: true } })).status()).toBe(204);
    expect(await (await toolRequest).json()).toEqual({ ok: true });
    const completion = `${endpoint}?id=${job.id}`;
    const finish = new Date();
    const payload = {
      status: "connected", interaction_id: "fixture-sdk-interaction",
      start_datetime: new Date(finish.getTime() - 60_000).toISOString().replace("Z", "+00:00"),
      end_datetime: finish.toISOString().replace("Z", "+00:00"),
      interaction_transcript: [
        { role: "agent", text: "This is an AI assistant." },
        { role: "handoff", event: "takeover", text: "Supervisor took over", at: finish.toISOString() },
        { role: "user", text: "I can hear you through my blue headphones.", at: finish.toISOString() },
        { role: "handoff", event: "hand_back", text: "Agent resumed", context: "The caller has blue headphones.", at: finish.toISOString() },
        { role: "keypad", event: "keypad_consent", text: "Caller agreed to continue via keypad",
          prompted_at: new Date(finish.getTime() - 3000).toISOString(), at: finish.toISOString() },
      ],
    };
    expect((await request.put(completion, { data: payload })).status()).toBe(401);
    const results = await Promise.all([
      request.put(completion, { headers, data: payload }), request.put(completion, { headers, data: payload }),
    ]);
    expect(results.map((response) => response.status())).toEqual([204, 204]);
    expect((await request.put(completion, { headers, data: { status: "failed" } })).status()).toBe(204);

    const written = await db.from("calls").select("id,agent_id,phone_number,outcome,sarvam_interaction_id,gate_decision,transcript")
      .eq("sarvam_call_id", `bridge:${job.id}`);
    expect(written.error).toBeNull();
    expect(written.data).toHaveLength(1);
    expect(written.data?.[0]).toMatchObject({
      agent_id: agent.data?.id, phone_number: phone, outcome: "connected",
      sarvam_interaction_id: payload.interaction_id, gate_decision: job.request.gateDecision,
      transcript: payload.interaction_transcript,
    });
    const audit = await db.from("call_audits").select("opted_out", { count: "exact" })
      .eq("call_id", written.data?.[0]?.id).single();
    expect(audit.error).toBeNull();
    expect(audit.count).toBe(1);
    const evidenceResponse = await page.request.get(`/api/compliance/evidence/${written.data?.[0]?.id}`);
    expect(evidenceResponse.ok()).toBe(true);
    expect(await evidenceResponse.json()).toMatchObject({
      keypad_consent: { method: "press_1", scope: "continue_call", confirmed_at: finish.toISOString() },
    });
  } finally {
    await db.auth.admin.deleteUser(user.id);
  }
});

/** Exercise the existing Call now action through the bridge completion endpoint. */
import { randomInt, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

test("runs agent tools on a bridged call and dispatches one confirmed callback", async ({ page, request }) => {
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
  const interactionId = `fixture-sdk-${randomUUID()}`;
  let rooms: { name: string; metadata: string; numParticipants: number }[] = [];
  const livekit = createServer((_, response) => {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ rooms }));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      livekit.once("error", reject);
      livekit.listen(3105, "127.0.0.1", resolve);
    });
    const agent = await db.from("agents").insert({
      sarvam_agent_id: sarvamAgentId, name: sarvamAgentId,
      capabilities: { keypad: true, callbacks: true, documents: true },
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
      sarvamAgentId, appVersion: 2, phoneNumber: phone, callerId: "+12025550124", keypad: true, callbacks: true,
      documents: true, durationSeconds: 1200,
      gateDecision: { allowed: true, decisionId: expect.any(String) },
    });
    const decision = await db.from("compliance_decisions").select("allowed,caller_id,source")
      .eq("id", job.request.gateDecision.decisionId).single();
    expect(decision.data).toEqual({ allowed: true, caller_id: "+12025550124", source: "call_now" });
    const olderCall = await db.from("call_events").update({
      data: { ...job.request, dialBy: new Date(Date.now() - 5 * 60_000).toISOString() },
    }).eq("id", job.id);
    expect(olderCall.error).toBeNull();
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
    const live = `/api/bridge/live?id=${job.id}`;
    rooms = [{
      name: `canopy-bridge-${job.id}`, numParticipants: 2,
      metadata: "canopy-live:" + JSON.stringify({ startedAt: new Date().toISOString(), interactionId }),
    }];
    const bill = `/api/bridge/live/bill?id=${job.id}`;
    expect((await request.get(bill)).status()).toBe(401);
    await page.goto("/live");
    const joining = page.waitForResponse((response) => response.url().endsWith(live) && response.request().method() === "POST");
    await page.getByRole("button", { name: "View transcript", exact: true }).click();
    const join = await joining;
    expect(join.status()).toBe(200);
    const { token } = await join.json();
    const listenerClaims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    expect(listenerClaims.video).toMatchObject({
      room: `canopy-bridge-${job.id}`, roomJoin: true, canSubscribe: true, canPublish: false,
    });
    const callInput = { call_id: job.id };
    expect(await (await page.request.get(bill)).json()).toMatchObject({ status: "not_requested" });
    const requestBill = await request.post("/api/tools/request_document", { headers: toolHeaders, data: callInput });
    expect(await requestBill.json()).toMatchObject({ status: "awaiting_upload" });
    const billStatus = await (await page.request.get(bill)).json();
    expect(billStatus).toMatchObject({
      status: "awaiting_upload", uploadUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:3100\/u\//),
      qr: expect.stringMatching(/^data:image\/png;base64,/),
    });
    expect((await request.get(billStatus.uploadUrl)).ok()).toBe(true);
    const document = await db.from("documents").select("interaction_id").eq("id", billStatus.documentId).single();
    expect(document.data?.interaction_id).toBe(`bridge:${job.id}`);
    expect(await (await request.post("/api/tools/get_document_result", { headers: toolHeaders, data: callInput })).json())
      .toMatchObject({ status: "pending" });
    const consent = request.post("/api/tools/request_keypad_consent", { headers: toolHeaders, data: { ...callInput, language: "hi" } });
    let consentCommand: { id: string; tool: string; language: string } | undefined;
    await expect.poll(async () => {
      const response = await request.get(workerKeypad, { headers });
      if (response.ok() && response.status() === 200) consentCommand = await response.json();
      return response.status();
    }).toBe(200);
    expect(consentCommand).toMatchObject({ tool: "request_keypad_consent", language: "hi" });
    expect((await request.put(`${workerKeypad}&id=${consentCommand?.id}`, { headers, data: { ok: true } })).status()).toBe(204);
    expect(await (await consent).json()).toEqual({ ok: true });
    const completion = `${endpoint}?id=${job.id}`;
    const finish = new Date();
    const propose = (phrase: string) => request.post("/api/tools/propose_callback", {
      headers: toolHeaders, data: { ...callInput, phrase, language: "en" },
    });
    const resolve = (data: object) => request.post("/api/tools/resolve_callback", { headers: toolHeaders, data: { ...callInput, ...data } });
    const confirm = (proposal: string) => resolve({ action: "confirm", proposal, reason: "Review the bill" });
    const callerTurn = (text: string) => request.patch(completion, { headers, data: { text, at: new Date().toISOString() } });
    const first = await (await propose("tomororw morning")).json();
    expect(first).toMatchObject({ status: "proposed", line: expect.stringContaining("10:00") });
    expect(await (await confirm(first.proposal)).json()).toMatchObject({ status: "needs_confirmation", line: first.line });
    expect((await callerTurn("Yes, that time works.")).status()).toBe(204);
    expect(await (await confirm(first.proposal)).json()).toMatchObject({ status: "confirmed", slot: first.slot });
    const phrase = "tomorrow at 11 a.m. IST";
    const proposal = await (await propose(phrase)).json();
    expect(proposal).toMatchObject({ status: "proposed", line: expect.stringContaining("11:00") });
    expect((await confirm(first.proposal)).status()).toBe(409);
    expect(await (await resolve({ action: "cancel" })).json()).toEqual({ status: "cancelled" });
    expect((await confirm(proposal.proposal)).status()).toBe(409);
    const revised = await (await propose(phrase)).json();
    expect((await callerTurn("Yes, but could you call at noon instead?")).status()).toBe(204);
    expect(await (await confirm(revised.proposal)).json()).toMatchObject({ status: "needs_confirmation" });
    expect((await callerTurn("Yes, that time works.")).status()).toBe(204);
    expect(await (await confirm(revised.proposal)).json()).toMatchObject({ status: "confirmed", slot: revised.slot });
    expect(await (await confirm(revised.proposal)).json()).toMatchObject({ status: "confirmed", slot: revised.slot });
    expect(await (await page.request.get(bill)).json()).toMatchObject({ callback: { status: "confirmed", slot: revised.slot } });
    const payload = {
      status: "connected", interaction_id: interactionId,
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
    const callbacks = await db.from("callbacks").select("phrase,scheduled_at,reason,status")
      .eq("source_call_id", written.data?.[0]?.id);
    expect(callbacks.error).toBeNull();
    expect(callbacks.data).toHaveLength(1);
    expect(callbacks.data?.[0]).toMatchObject({ phrase, reason: "Review the bill", status: "queued" });
    expect(Date.parse(callbacks.data?.[0]?.scheduled_at)).toBe(Date.parse(revised.slot));
    await page.goto("/callbacks");
    await expect(page.getByRole("row").filter({ hasText: sarvamAgentId })).toContainText("Queued");
    const due = await db.from("callbacks").update({ scheduled_at: new Date(Date.now() - 1000).toISOString() })
      .eq("source_call_id", written.data?.[0]?.id);
    expect(due.error).toBeNull();
    const tick = () => request.post("/api/cron/callbacks", { headers: { Authorization: "Bearer local-cron-fixture-secret" } });
    const dispatch = await Promise.all([tick(), tick()]);
    expect(dispatch.every((response) => response.ok())).toBe(true);
    const summaries = await Promise.all(dispatch.map((response) => response.json()));
    expect(summaries.reduce((sent, summary) => sent + summary.sent, 0)).toBe(1);
    const followUp = await request.post(endpoint, { headers });
    expect(followUp.status()).toBe(200);
    expect((await followUp.json()).request).toMatchObject({
      phoneNumber: phone, sarvamAgentId, callerId: "+12025550124", durationSeconds: 1200,
      callbackContext: { phrase, reason: "Review the bill", language: "en", initialLanguage: "English", opening: expect.stringContaining("calling back") },
    });
    expect((await request.post(endpoint, { headers })).status()).toBe(204);
    await page.reload();
    await expect(page.getByRole("row").filter({ hasText: sarvamAgentId })).toContainText("Sent to bridge");
    const evidenceResponse = await page.request.get(`/api/compliance/evidence/${written.data?.[0]?.id}`);
    expect(evidenceResponse.ok()).toBe(true);
    expect(await evidenceResponse.json()).toMatchObject({
      keypad_consent: { method: "press_1", scope: "continue_call", confirmed_at: finish.toISOString() },
    });
  } finally {
    livekit.close();
    await db.auth.admin.deleteUser(user.id);
  }
});

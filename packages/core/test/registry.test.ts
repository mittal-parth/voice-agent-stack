/** Verify tool authentication, input validation, and finished-call dispatch. */
import { expect, it, vi } from "vitest";
import { z } from "zod";
import {
  capabilities, dispatchFinishedCall, dispatchTool, finishedCallHandlers,
  isToolAuthorized, keypadConsentEvidence, keypadResultInput, keypadToolInput, normalizeFinishedCall, registerTool,
} from "../src";

it("fails closed on invalid tool credentials and dispatches only validated inputs", async () => {
  expect(isToolAuthorized("Bearer key", "key")).toBe(true);
  expect(isToolAuthorized("Bearer incorrect", "key")).toBe(false);
  expect(isToolAuthorized(null, "key")).toBe(false);
  expect(isToolAuthorized("Bearer key", undefined)).toBe(false);

  const run = vi.fn((value: { text: string }) => value.text.toUpperCase());
  registerTool("example", { input: z.object({ text: z.string() }), run });
  expect(await dispatchTool("missing", {})).toMatchObject({ status: 404 });
  expect(await dispatchTool("example", { text: 5 })).toMatchObject({ status: 400 });
  expect(await dispatchTool("example", { text: "hello" })).toEqual({ status: 200, body: "HELLO" });
  expect(run).toHaveBeenCalledTimes(1);
});

it("allows a call binding for PIN verification and rejects supplied PINs", () => {
  const call_id = "c0fdd80b-1a64-454a-8676-28c959003626";
  expect(capabilities.get("keypad")?.sarvam.tools).toEqual(["check_pin", "press_key", "request_keypad_consent"]);
  expect(keypadToolInput("check_pin", { call_id })).toEqual({
    callId: call_id, operation: { tool: "check_pin", language: "en" },
  });
  expect(keypadToolInput("check_pin", { call_id, pin: "0000" })).toBeNull();
  expect(keypadToolInput("press_key", { call_id, key: "12" })).toBeNull();
  expect(keypadToolInput("press_key", { call_id, key: "#" })?.operation).toEqual({ tool: "press_key", key: "#" });
  expect(keypadResultInput.safeParse({ ok: true, digits: "0000" }).success).toBe(false);
});

it("exports scoped press-one evidence only for a valid bridge confirmation turn", () => {
  const prompted_at = "2026-12-01T12:00:01Z";
  const at = "2026-12-01T12:00:02Z";
  const evidence = { role: "keypad", event: "keypad_consent", prompted_at, at };
  expect(keypadConsentEvidence([
    { ...evidence, role: "agent" }, { ...evidence, at: "2026-12-01T12:00:00Z" },
  ])).toBeNull();
  expect(keypadConsentEvidence([evidence])).toEqual({
    method: "press_1", scope: "continue_call", prompted_at, confirmed_at: at,
  });
});

it("normalizes an outbound result using the stored contact and dispatches the durable ID", async () => {
  const gateDecision = { allowed: true, reason: "Within calling policy" };
  const result = normalizeFinishedCall({
    attempt_id: "attempt-1", app_id: "agent-1", status: "connected", duration: 12,
    final_agent_variables: { heard: true }, interaction_transcript: [{ role: "user", en_text: "Yes." }],
  }, { sarvamAgentId: "agent-1", phoneNumber: "+12025550123", gateDecision }, new Date("2026-01-01T00:00:12Z"));
  expect(result).toMatchObject({
    phoneNumber: "+12025550123", sarvamCallId: "attempt-1",
    startedAt: "2026-01-01T00:00:00.000Z", outcome: "connected",
    variables: { heard: true },
  });

  if (!result) throw new Error("Expected a call");
  const handler = vi.fn();
  finishedCallHandlers.set("example", handler);
  try {
    const stored = { ...result, id: "stored-call-1", gateDecision };
    await dispatchFinishedCall(stored);
    expect(handler).toHaveBeenCalledWith(stored);
  } finally {
    finishedCallHandlers.delete("example");
  }
});

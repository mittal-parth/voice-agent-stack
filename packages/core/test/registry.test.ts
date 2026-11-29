/** Verify tool authentication, input validation, and finished-call dispatch. */
import { expect, it, vi } from "vitest";
import { z } from "zod";
import {
  checkContact, dispatchFinishedCall, dispatchTool, finishedCallHandlers, getCallingWindow,
  isToolAuthorized, normalizeFinishedCall, registerTool,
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

it("normalizes an outbound result using the stored contact and dispatches the durable ID", async () => {
  const gateDecision = checkContact({ agentId: "agent-1", phoneNumber: "+12025550123" });
  const result = normalizeFinishedCall({
    attempt_id: "attempt-1", app_id: "agent-1", status: "connected", duration: 12,
    final_agent_variables: { heard: true }, interaction_transcript: [{ role: "user", en_text: "Yes." }],
  }, { sarvamAgentId: "agent-1", phoneNumber: "+12025550123", gateDecision }, new Date("2026-01-01T00:00:12Z"));
  expect(result).toMatchObject({
    phoneNumber: "+12025550123", sarvamCallId: "attempt-1",
    startedAt: "2026-01-01T00:00:00.000Z", outcome: "connected",
    variables: { heard: true },
  });
  expect(getCallingWindow()).toEqual({ start: "09:00", end: "19:00" });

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

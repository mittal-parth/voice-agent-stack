/** Verify India-local callback proposals and the caller's confirmed slot. */
import { describe, expect, it } from "vitest";
import { confirmedCallback, dispatchTool } from "../src";
import { proposeCallback } from "../src/callbacks/slots";

const secret = "fixture-callback-signing-key";

describe("callback proposals", () => {
  it("resolves parso shaam from the India-local date across a month boundary", () => {
    const at = new Date("2026-12-30T20:00:00Z");
    const slot = "2027-01-02T12:30:00.000Z";
    expect(proposeCallback({ phrase: "parso shaam", language: "hinglish" }, secret, at)).toMatchObject({
      status: "proposed", slot, line: expect.stringContaining("dobara call karun"),
    });
    expect(proposeCallback({ phrase: "परसों शाम।", language: "hi" }, secret, at)).toMatchObject({
      status: "proposed", slot, line: expect.stringContaining("फिर से फ़ोन"),
    });
    expect(proposeCallback({ phrase: "day after tomorrow evening", language: "en" }, secret, at)).toMatchObject({
      status: "proposed", slot, line: expect.stringContaining("call you back"),
    });
  });

  it("stays within the same day part and asks again when the window has ended", () => {
    expect(proposeCallback({ phrase: "today evening", language: "en" }, secret, new Date("2026-11-30T13:00:00Z")))
      .toMatchObject({ status: "proposed", slot: "2026-11-30T13:01:00.000Z" });
    const later = new Date("2026-11-30T13:29:00Z");
    expect(proposeCallback({ phrase: "today evening", language: "en" }, secret, later))
      .toMatchObject({ status: "needs_clarification" });
    expect(proposeCallback({ phrase: "sometime later", language: "en" }, secret, later))
      .toMatchObject({ status: "needs_clarification" });
    expect(proposeCallback({ phrase: "tomorrow constructor", language: "en" }, secret, later))
      .toMatchObject({ status: "needs_clarification" });
  });

  it("reads a conversational request and a revised exact time without moving it silently", () => {
    const at = new Date("2026-12-01T09:00:00Z");
    expect(proposeCallback({ phrase: "Could you call me back tomororw morning, please?", language: "en" }, secret, at))
      .toMatchObject({ status: "proposed", slot: "2026-12-02T04:30:00.000Z" });
    expect(proposeCallback({ phrase: "tomorrow at 11 a.m. IST", language: "en" }, secret, at))
      .toMatchObject({ status: "proposed", slot: "2026-12-02T05:30:00.000Z" });
    expect(proposeCallback({ phrase: "कल सुबह ११ बजे", language: "hi" }, secret, at))
      .toMatchObject({ status: "proposed", slot: "2026-12-02T05:30:00.000Z" });
    expect(proposeCallback({ phrase: "tomorrow at 8 pm", language: "en" }, secret, at))
      .toMatchObject({ status: "needs_clarification" });
  });

  it("queues only an approved proposal and preserves its exact slot and original context", async () => {
    const original = { phrase: "Parso shaam!", language: "hinglish" } as const;
    const result = await dispatchTool("propose_callback", original, { authorizationSecret: secret });
    expect(result).toMatchObject({ status: 200, body: { status: "proposed" } });
    const { slot, proposal } = result.body as { slot: string; proposal: string };
    const variables = {
      callback_requested: true, callback_slot: slot, callback_proposal: proposal,
      callback_phrase: original.phrase, callback_reason: "Review the repayment options", language: original.language,
    };
    expect(confirmedCallback(variables, secret)).toEqual({
      ...original, scheduledAt: slot, reason: "Review the repayment options",
    });
    expect(confirmedCallback({ ...variables, callback_requested: false }, secret)).toBeNull();
    expect(confirmedCallback({ ...variables, callback_slot: "2026-11-30T12:00:00.000Z" }, secret)).toBeNull();
    expect(confirmedCallback({ ...variables, callback_phrase: "kal shaam" }, secret)).toBeNull();
    expect(confirmedCallback(variables, "wrong-secret")).toBeNull();
  });
});

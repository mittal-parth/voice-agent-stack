/** Validate the public keypad tool contract and read verified consent evidence. */
import { z } from "zod";
import type { KeypadOperation } from "./types";

const callId = z.uuid();
const language = z.enum(["en", "hi"]).default("en");
const captureInput = z.strictObject({ call_id: callId, language });
const pressInput = z.strictObject({ call_id: callId, key: z.string().regex(/^[0-9*#]$/) });

export const keypadResultInput = z.strictObject({ ok: z.boolean() });
export const keypadToolTimeoutMs = 25_000;

/** Accept a call binding and menu instructions from an authenticated Sarvam tool. */
export function keypadToolInput(tool: string, value: unknown): { callId: string; operation: KeypadOperation } | null {
  if (tool === "check_pin" || tool === "request_keypad_consent") {
    const input = captureInput.safeParse(value);
    return input.success ? { callId: input.data.call_id, operation: { tool, language: input.data.language } } : null;
  }
  if (tool === "press_key") {
    const input = pressInput.safeParse(value);
    return input.success ? { callId: input.data.call_id, operation: { tool, key: input.data.key } } : null;
  }
  return null;
}

const consentTurn = z.object({
  role: z.literal("keypad"),
  event: z.literal("keypad_consent"),
  at: z.iso.datetime({ offset: true }),
  prompted_at: z.iso.datetime({ offset: true }),
});

/** Extract the worker's confirmation timestamp and the scope of the spoken consent request. */
export function keypadConsentEvidence(transcript: unknown[]) {
  for (const turn of transcript) {
    const result = consentTurn.safeParse(turn);
    if (!result.success) continue;
    const { at, prompted_at } = result.data;
    if (Date.parse(at) < Date.parse(prompted_at)) continue;
    return { method: "press_1", scope: "continue_call", prompted_at, confirmed_at: at } as const;
  }
  return null;
}

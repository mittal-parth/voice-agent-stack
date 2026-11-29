/** Normalize provider callbacks and expose the initial pre-dial gate implementation. */
import { z } from "zod";
import type { CallingWindow, FinishedCall, GateDecision, OutboundAttempt, PreDialContact } from "./types";

export const phoneNumber = z.string().regex(/^\+[1-9]\d{6,14}$/);

const webhook = z.object({
  attempt_id: z.string().min(1),
  app_id: z.string().min(1),
  status: z.enum(["connected", "no_answer", "busy", "failed"]).optional(),
  completion_status: z.string().min(1).nullish(),
  connectivity_status: z.string().min(1).nullish(),
  user_phone_number: phoneNumber.nullish(),
  duration: z.number().nonnegative().max(86_400).nullish(),
  end_datetime: z.iso.datetime({ offset: true }).nullish(),
  start_datetime: z.iso.datetime({ offset: true }).nullish(),
  interaction_id: z.string().min(1).nullish(),
  final_agent_variables: z.record(z.string(), z.unknown()).nullish(),
  output_agent_variables: z.record(z.string(), z.unknown()).nullish(),
  interaction_transcript: z.array(z.unknown()).nullish(),
});

/** Produce the immutable call fields from a verified Sarvam delivery. */
export function normalizeFinishedCall(
  input: unknown,
  outbound?: OutboundAttempt,
  receivedAt = new Date(),
): FinishedCall | null {
  const parsed = webhook.safeParse(input);
  if (!parsed.success) return null;

  const call = parsed.data;
  if (outbound && call.app_id !== outbound.sarvamAgentId) return null;

  const number = outbound?.phoneNumber ?? call.user_phone_number;
  const outcome = outbound ? call.status : call.connectivity_status ?? call.completion_status;
  if (!number || !outcome) return null;

  const finishedAt = call.end_datetime ?? receivedAt.toISOString();
  const startedAt = call.start_datetime ??
    (call.duration == null ? null : new Date(new Date(finishedAt).getTime() - call.duration * 1000).toISOString());

  return {
    sarvamCallId: call.attempt_id,
    sarvamAgentId: call.app_id,
    phoneNumber: number,
    startedAt,
    finishedAt,
    outcome,
    transcript: call.interaction_transcript ?? [],
    variables: { ...call.final_agent_variables, ...call.output_agent_variables },
    interactionId: call.interaction_id ?? null,
  };
}

/** Supply the Phase 0 decision until the compliance track installs its gate. */
export const checkContact: (contact: PreDialContact) => GateDecision = () => ({
  allowed: true, reason: "Phase 0 gate",
});

/** Supply the Phase 0 local calling window until sector rules are installed. */
export function getCallingWindow(): CallingWindow {
  return { start: "09:00", end: "19:00" };
}

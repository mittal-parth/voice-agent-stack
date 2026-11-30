/** Contracts shared by capability tracks and Canopy's HTTP entry points. */
import type { z } from "zod";
import type { GateDecision } from "./compliance";

export type * from "./compliance";
export type * from "./bridge";

export interface Capability {
  id: string;
  settings: z.ZodType;
  sarvam: {
    tools: readonly string[];
    variables: readonly string[];
    promptSnippet: string;
    /** Track-owned Sarvam draft patch for the variables and prompt sections it provides. */
    draftPatch?: Record<string, unknown>;
  };
}

export interface ToolContext {
  attemptId?: string;
  authorizationSecret?: string;
}

export interface Tool<Input> {
  input: z.ZodType<Input>;
  run: (input: Input, context: ToolContext) => unknown | Promise<unknown>;
}

export interface FinishedCall {
  sarvamCallId: string;
  sarvamAgentId: string;
  phoneNumber: string;
  startedAt: string | null;
  finishedAt: string;
  outcome: string;
  transcript: unknown[];
  variables: Record<string, unknown>;
  interactionId: string | null;
}

export interface StoredCall extends FinishedCall {
  id: string;
  gateDecision: GateDecision | null;
}

export interface OutboundAttempt {
  sarvamAgentId: string;
  phoneNumber: string;
  gateDecision: GateDecision;
}

/** Handlers may run again if Sarvam retries a delivery. Use the stored call ID for idempotency. */
export type FinishedCallHandler = (call: StoredCall) => void | Promise<void>;

export interface ConfirmedCallback {
  phrase: string;
  scheduledAt: string;
  reason: string;
  language: "en" | "hi" | "hinglish";
}

export type CallbackStatus = "queued" | "dispatching" | "sent" | "blocked" | "needs_review";

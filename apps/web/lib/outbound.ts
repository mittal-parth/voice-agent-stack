/** Send outbound calls and retain the verified result and its follow-up work. */
import { randomUUID } from "node:crypto";
import { auditCall, confirmedCallback, dispatchFinishedCall, type FinishedCall, type StoredCall } from "@canopy/core";
import type { BridgeCallRequest, ConsoleAgent } from "@canopy/db";
import type { OutboundCall } from "@canopy/sarvam";
import type { repository, voiceAgents } from "./canopy";

export const bridgeCallDurationSeconds = 20 * 60;

/** Reject tools targeting an old claim whose phone leg can no longer be active. */
export function bridgeToolWindowOpen(call: BridgeCallRequest) {
  return Date.now() < Date.parse(call.dialBy) + (call.durationSeconds ?? bridgeCallDurationSeconds) * 1000;
}

/** Capture the enabled tools and duration when a call is queued. */
export function bridgeCallSettings(agent: ConsoleAgent) {
  return {
    durationSeconds: bridgeCallDurationSeconds,
    takeover: agent.capabilities.takeover === true,
    keypad: agent.capabilities.keypad === true,
    callbacks: agent.capabilities.callbacks === true,
    documents: agent.capabilities.documents === true,
  };
}

export function outboundWebhook() {
  const origin = process.env.CANOPY_PUBLIC_URL;
  if (!origin) return null;
  const url = new URL("/api/webhooks/sarvam", origin);
  const local = process.env.NODE_ENV === "development" && url.hostname === "127.0.0.1";
  return url.protocol === "https:" || local ? url : null;
}

/** Store a verified completion and queue any callback the caller confirmed. */
export async function recordFinishedCall(
  db: NonNullable<ReturnType<typeof repository>>,
  call: FinishedCall,
  decision: StoredCall["gateDecision"],
) {
  const stored = await db.saveFinishedCall(call, decision);
  if (!stored) return;
  const audit = auditCall(stored);
  await db.recordCallAudit(stored.id, audit);
  const callback = !audit.optedOut && confirmedCallback(stored.variables, process.env.CANOPY_TOOL_SECRET);
  if (callback) await db.enqueueCallback(stored.id, callback);
  await dispatchFinishedCall(stored);
}

/** Use an authenticated webhook URL for both immediate and scheduled outbound calls. */
export async function sendOutbound(
  db: NonNullable<ReturnType<typeof repository>>,
  sarvam: NonNullable<ReturnType<typeof voiceAgents>>,
  webhook: URL,
  agent: ConsoleAgent,
  phoneNumber: string,
  gateDecision: NonNullable<StoredCall["gateDecision"]>,
  context?: Pick<OutboundCall["app_config"], "agent_variables" | "app_overrides">,
) {
  const config = agent.outbound_config;
  if (!config) throw new Error("Agent outbound settings are missing");
  const token = randomUUID();
  await db.reserveOutbound(token, { sarvamAgentId: agent.sarvam_agent_id, phoneNumber, gateDecision });
  const callback = new URL(webhook);
  callback.searchParams.set("token", token);
  const { attempt_id } = await sarvam.createOutboundCall({
    app_config: {
      app_id: agent.sarvam_agent_id,
      app_version: config.appVersion,
      connection_config: {
        connection_id: config.connectionId,
        agent_phone_number: config.agentPhoneNumber,
      },
      ...context,
    },
    user_config: { user_phone_number: phoneNumber },
    webhook_config: { url: callback.toString() },
  });
  if (typeof attempt_id !== "string" || !attempt_id) throw new Error("Missing Sarvam attempt ID");
  const reservation = await db.bindOutbound(token, attempt_id);
  if (reservation.earlyCallback?.sarvamCallId === attempt_id) {
    await recordFinishedCall(db, reservation.earlyCallback, reservation.gateDecision);
  }
  if (reservation.earlyCallback) await db.clearOutboundCallback(token, reservation);
  return attempt_id;
}

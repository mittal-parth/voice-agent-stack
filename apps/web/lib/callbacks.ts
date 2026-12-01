/** Dispatch due callbacks through the same outbound path as Call now. */
import { randomUUID } from "node:crypto";
import { bridgeCallbackProposalInput, bridgeCallbackResolutionInput, confirmedCallback, phoneNumber, proposeCallback } from "@canopy/core";
import { gateOutboundContact } from "./compliance";
import { repository, voiceAgents } from "./canopy";
import { bridgeCallSettings, bridgeToolWindowOpen, outboundWebhook, sendOutbound } from "./outbound";

const openings = {
  en: "Hello, I’m calling back as we agreed. Is now still a good time?",
  hi: "नमस्ते, जैसा तय हुआ था, मैं दोबारा फ़ोन कर रहा हूँ। क्या अभी बात कर सकते हैं?",
  hinglish: "Namaste, jaise tay hua tha, main callback kar raha hoon. Kya abhi baat kar sakte hain?",
};

const providerLanguage = { en: "English", hi: "Hindi", hinglish: "Hindi" } as const;

/** Bind an offer and the caller’s answer to the current phone call. */
export async function handleBridgeCallbackTool(tool: "propose_callback" | "resolve_callback", payload: unknown, secret: string) {
  const proposal = tool === "propose_callback" ? bridgeCallbackProposalInput.safeParse(payload).data : undefined;
  const resolution = tool === "resolve_callback" ? bridgeCallbackResolutionInput.safeParse(payload).data : undefined;
  const callId = proposal?.call_id ?? resolution?.call_id;
  if (!callId) return Response.json({ status: "invalid_input" }, { status: 400 });
  const db = repository();
  const call = (await db?.findBridgeCall(callId))?.request;
  if (!db || !call?.callbacks || !bridgeToolWindowOpen(call)) {
    return Response.json({ status: "call_unavailable" }, { status: 409 });
  }

  const stale = () => Response.json({ status: "proposal_changed", line: "Please offer the caller a fresh callback time." }, { status: 409 });
  if (proposal) {
    const result = proposeCallback(proposal, secret);
    if (result.status !== "proposed") return Response.json(result);
    const existing = call.agentCallback;
    const next = existing?.phrase === proposal.phrase && existing.language === proposal.language && existing.slot === result.slot
      ? existing : { id: randomUUID(), phrase: proposal.phrase, language: proposal.language, slot: result.slot,
        signature: result.proposal, line: result.line, offeredAt: new Date().toISOString() };
    if (next !== existing && !await db.updateBridgeAgentCallback(callId, call, next)) return stale();
    return Response.json({ status: result.status, proposal: next.id, slot: next.slot, line: next.line });
  }
  if (resolution?.action === "cancel") {
    if (call.agentCallback !== null && !await db.updateBridgeAgentCallback(callId, call, null)) return stale();
    return Response.json({ status: "cancelled" });
  }
  const offer = call.agentCallback;
  if (!offer || resolution?.action !== "confirm" || offer.id !== resolution.proposal || Date.parse(offer.slot) <= Date.now()) return stale();
  if (offer.confirmed) return Response.json({ status: "confirmed", slot: offer.slot });
  // The transcript and tool messages travel independently from Sarvam.
  let accepted = await db.bridgeCallbackAccepted(callId, offer.id);
  for (let attempt = 0; !accepted && attempt < 4; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    accepted = await db.bridgeCallbackAccepted(callId, offer.id);
  }
  if (!accepted) {
    return Response.json({ status: "needs_confirmation", line: offer.line });
  }
  const variables = {
    callback_requested: true, callback_phrase: offer.phrase, callback_slot: offer.slot,
    callback_proposal: offer.signature, callback_reason: resolution.reason || "Caller requested a follow-up", language: offer.language,
  };
  if (!confirmedCallback(variables, secret)) return stale();
  if (!await db.updateBridgeAgentCallback(callId, call, { ...offer, confirmed: variables })) return stale();
  return Response.json({ status: "confirmed", slot: offer.slot });
}

/** Claim each due row before dialing so overlapping runs cannot place duplicate calls. */
export async function dispatchDueCallbacks() {
  const db = repository();
  const sarvam = voiceAgents();
  const webhook = outboundWebhook();
  const callerId = phoneNumber.safeParse(process.env.CANOPY_BRIDGE_CALLER_ID);
  const bridgeCaller = process.env.CANOPY_BRIDGE_SECRET && callerId.success ? callerId.data : null;
  const native = sarvam && webhook ? { sarvam, webhook } : null;
  if (!db || (!bridgeCaller && !native)) return null;

  const tick = Date.now();
  const now = new Date(tick).toISOString();
  await db.expireCallbackClaims(new Date(tick - 5 * 60_000).toISOString());
  const due = await db.listDueCallbacks(now);
  const results = await Promise.allSettled(due.map(async (callback) => {
    const { agent_id, phone_number, sarvam_call_id } = callback.calls;
    const bridged = sarvam_call_id.startsWith("bridge:");
    const agent = await db.getAgent(agent_id);
    if (!await db.claimCallback(callback.id, now)) return "claimed_elsewhere";
    if (!agent?.outbound_config) {
      await db.finishCallbackDispatch(callback.id, "needs_review", "Agent outbound settings are missing");
      return "needs_review";
    }
    if (bridged ? !bridgeCaller : !native) {
      await db.finishCallbackDispatch(callback.id, "needs_review", "The original call’s outbound path is unavailable");
      return "needs_review";
    }

    let attemptId: string;
    try {
      const gate = await gateOutboundContact(db, agent, phone_number, "callback", {
        callerId: bridged ? bridgeCaller ?? undefined : undefined,
      });
      if (!gate.allowed) {
        await db.finishCallbackDispatch(callback.id, "blocked", gate.reason);
        return "blocked";
      }
      if (bridged && bridgeCaller) {
        const id = randomUUID();
        await db.queueBridgeCall(id, {
          sarvamAgentId: agent.sarvam_agent_id, appVersion: agent.outbound_config.appVersion,
          phoneNumber: phone_number, callerId: bridgeCaller, gateDecision: gate,
          dialBy: new Date(Date.now() + 60_000).toISOString(), ...bridgeCallSettings(agent),
          callbackContext: {
            phrase: callback.phrase, reason: callback.reason, language: callback.language,
            initialLanguage: providerLanguage[callback.language], opening: openings[callback.language],
          },
        });
        attemptId = `bridge:${id}`;
      } else if (native) {
        attemptId = await sendOutbound(db, native.sarvam, native.webhook, agent, phone_number, gate, {
          agent_variables: {
            callback_phrase: callback.phrase, callback_reason: callback.reason, language: callback.language,
          },
          app_overrides: {
            initial_language_name: providerLanguage[callback.language], initial_bot_message: openings[callback.language],
          },
        });
      } else {
        throw new Error("Outbound path is unavailable");
      }
    } catch {
      await db.finishCallbackDispatch(callback.id, "needs_review", "Outbound submission could not be confirmed");
      return "needs_review";
    }

    await db.finishCallbackDispatch(callback.id, "sent", null, attemptId);
    return "sent";
  }));

  if (results.some((result) => result.status === "rejected")) {
    throw new Error("Could not finish callback dispatch");
  }
  return { due: due.length, sent: results.filter((result) => result.status === "fulfilled" && result.value === "sent").length };
}

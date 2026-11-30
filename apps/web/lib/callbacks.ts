/** Dispatch due callbacks through the same outbound path as Call now. */
import { gateOutboundContact } from "./compliance";
import { repository, voiceAgents } from "./canopy";
import { outboundWebhook, sendOutbound } from "./outbound";

const openings = {
  en: "Hello, I’m calling back as we agreed. Is now still a good time?",
  hi: "नमस्ते, जैसा तय हुआ था, मैं दोबारा फ़ोन कर रहा हूँ। क्या अभी बात कर सकते हैं?",
  hinglish: "Namaste, jaise tay hua tha, main callback kar raha hoon. Kya abhi baat kar sakte hain?",
};

const providerLanguage = { en: "English", hi: "Hindi", hinglish: "Hindi" };

/** Claim each due row before dialing so overlapping runs cannot place duplicate calls. */
export async function dispatchDueCallbacks() {
  const db = repository();
  const sarvam = voiceAgents();
  const webhook = outboundWebhook();
  if (!db || !sarvam || !webhook) return null;

  const tick = Date.now();
  const now = new Date(tick).toISOString();
  await db.expireCallbackClaims(new Date(tick - 5 * 60_000).toISOString());
  const due = await db.listDueCallbacks(now);
  const results = await Promise.allSettled(due.map(async (callback) => {
    const { agent_id, phone_number } = callback.calls;
    const agent = await db.getAgent(agent_id);
    if (!await db.claimCallback(callback.id, now)) return "claimed_elsewhere";
    if (!agent?.outbound_config) {
      await db.finishCallbackDispatch(callback.id, "needs_review", "Agent outbound settings are missing");
      return "needs_review";
    }

    let attemptId: string;
    try {
      const gate = await gateOutboundContact(db, agent, phone_number, "callback");
      if (!gate.allowed) {
        await db.finishCallbackDispatch(callback.id, "blocked", gate.reason);
        return "blocked";
      }
      attemptId = await sendOutbound(db, sarvam, webhook, agent, phone_number, gate, {
        agent_variables: {
          callback_phrase: callback.phrase,
          callback_reason: callback.reason,
          language: callback.language,
        },
        app_overrides: {
          initial_language_name: providerLanguage[callback.language],
          initial_bot_message: openings[callback.language],
        },
      });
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

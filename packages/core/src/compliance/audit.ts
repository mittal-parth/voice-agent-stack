/** Flag calls for supervisor review and detect explicit caller opt-outs. */
import { z } from "zod";
import type { AuditFinding, CallAudit, Capability, FinishedCall } from "../types";

const ai = /\b(?:automated (?:voice )?assistant|virtual assistant|ai (?:voice )?assistant)\b|एआई (?:वॉइस )?(?:सहायक|असिस्टेंट)|स्वचालित सहायक/iu;
const recording = /\b(?:call (?:may be |is being |will be |is )recorded|call recording)\b|कॉल (?:रिकॉर्ड|की रिकॉर्डिंग)/iu;
const optOutQuestion = /\b(?:would you like|do you want|you can|to opt)[^.!?]{0,60}\b(?:opt out|stop (?:receiving |getting )?(?:future )?calls|do not call)\b|दोबारा फ़ोन न (?:करने|करें)/iu;
const optOut = /\b(?:do not call(?: me)?(?: again| anymore)?|don't call(?: me)?(?: again| anymore)?|stop calling(?: me)?|remove (?:me|my number) from (?:your )?(?:call |contact )?list|(?:i (?:want|would like) to )opt out)\b|(?:mujhe |dobara )?call mat kar(?:na|o)?\b|(?:मुझे |दोबारा )?(?:कॉल|फ़ोन|फोन) मत कर(?:ना|ो|ें)?/iu;
const temporaryOptOut = /\b(?:now|today|tonight|this (?:afternoon|evening|week|morning)|until|during|before|after)\b|अभी|आज|कल|\b(?:abhi|aaj|kal)\b/iu;
const optOutAcknowledged = /\b(?:won't call|will not call|removed|opted out|stop calling|no more calls)\b|(?:दोबारा|फिर) (?:कॉल|फ़ोन|फोन) नहीं/iu;
const abuse = /\b(?:i (?:will|'ll) (?:hurt|harm|kill) you|we (?:will|'ll) (?:hurt|harm) you|you (?:idiot|moron)|we will shame you)\b|तुम बेवकूफ हो|तुम्हें मार दूँगा/iu;
const agentRoles = new Set(["agent", "assistant", "bot"]);
const callerRoles = new Set(["caller", "user", "customer"]);
const connectedOutcomes = new Set(["connected", "completed", "success", "successful"]);
const disconnectedOutcomes = new Set(["no_answer", "busy", "failed"]);
const turnInput = z.object({
  role: z.string(), en_text: z.string().optional(), text: z.string().optional(),
});

export const disclosureCapability: Capability = {
  id: "disclosure",
  settings: z.object({}),
  sarvam: {
    tools: [],
    variables: [],
    promptSnippet: "In the caller’s language, identify yourself as an automated assistant, name the organization, and disclose recording if configured before discussing personal information. Explain how to stop future calls. If the caller asks you to stop calling, acknowledge the request, stop the discussion and close the call without scheduling follow-up. Never threaten, shame, or misrepresent the consequences of nonpayment.",
  },
};

/** Complete a conservative, versioned transcript audit using the available call evidence. */
export function auditCall(call: Pick<FinishedCall, "outcome" | "transcript">): CallAudit {
  const turns = call.transcript.flatMap((value) => {
    const parsed = turnInput.safeParse(value);
    if (!parsed.success) return [];
    const { text, en_text, role } = parsed.data;
    const wording = [text, en_text].filter(Boolean).join(" ").trim();
    return wording ? [{ role, wording }] : [];
  });
  const agent = turns.filter(({ role }) => agentRoles.has(role));
  const optOutIndex = turns.findIndex(({ role, wording }) =>
    callerRoles.has(role) && optOut.test(wording) && !temporaryOptOut.test(wording));
  const optedOut = optOutIndex !== -1;
  const findings: AuditFinding[] = [];
  const outcome = call.outcome.toLowerCase().replaceAll(/[ -]/g, "_");

  if (!turns.length || !agent.length) {
    if (connectedOutcomes.has(outcome)) findings.push({ code: "missing_transcript" });
  } else {
    if (!agent.some(({ wording }) => ai.test(wording))) findings.push({ code: "missing_ai_disclosure" });
    if (!agent.some(({ wording }) => recording.test(wording))) findings.push({ code: "missing_recording_disclosure" });
    if (!agent.some(({ wording }) => optOutQuestion.test(wording))) findings.push({ code: "missing_opt_out" });
  }
  if (optedOut && !turns.slice(optOutIndex + 1).some(({ role, wording }) =>
    agentRoles.has(role) && optOutAcknowledged.test(wording))) {
    findings.push({ code: "opt_out_unacknowledged", excerpt: turns[optOutIndex].wording.slice(0, 400) });
  }
  const abusiveTurn = agent.find(({ wording }) => abuse.test(wording));
  if (abusiveTurn) findings.push({ code: "abusive_language", excerpt: abusiveTurn.wording.slice(0, 400) });
  if (disconnectedOutcomes.has(outcome) && agent.length && turns.some(({ role }) => callerRoles.has(role))) {
    findings.push({ code: "outcome_mismatch" });
  }
  return { version: 1, optedOut, findings };
}

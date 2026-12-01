/** Resolve named callback windows and read confirmed requests from finished calls. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getCallingWindow } from "../compliance/policy";
import type { ConfirmedCallback } from "../types";

export const CALLBACK_TIME_ZONE = "Asia/Kolkata";

const phrase = z.string().trim().min(1).max(200);
const language = z.enum(["en", "hi", "hinglish"]);
const reason = z.string().trim().min(1).max(500);

export const callbackProposalInput = z.object({ phrase, language });
export const bridgeCallbackProposalInput = callbackProposalInput.extend({ call_id: z.uuid() });
export const bridgeCallbackResolutionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), call_id: z.uuid(), proposal: z.string().uuid(), reason: reason.optional() }),
  z.object({ action: z.literal("cancel"), call_id: z.uuid() }),
]);

const confirmedVariables = z.object({
  callback_requested: z.union([z.literal(true), z.literal("true")]),
  callback_phrase: phrase,
  callback_slot: z.iso.datetime(),
  callback_proposal: z.string().regex(/^[a-f0-9]{64}$/),
  callback_reason: reason,
  language,
});

const relativeDay = /(?:^|\s)(day after tomorrow|tomorrow|today|parso|parson|kal|aaj|परसों|कल|आज)(?:\s+|$)/u;
const dayOffsets: Record<string, number> = {
  "day after tomorrow": 2, tomorrow: 1, today: 0,
  parso: 2, parson: 2, kal: 1, aaj: 0, "परसों": 2, "कल": 1, "आज": 0,
};
const dayParts: Record<string, readonly [number, number, number]> = {
  morning: [9, 12, 10], subah: [9, 12, 10], "सुबह": [9, 12, 10],
  afternoon: [12, 17, 14], dopahar: [12, 17, 14], "दोपहर": [12, 17, 14],
  evening: [17, 21, 18], shaam: [17, 21, 18], sham: [17, 21, 18], "शाम": [17, 21, 18],
};
const indiaOffset = 330 * 60_000;
const clarification = {
  en: "What time works for you? You can say tomorrow morning or tomorrow at 11 a.m.",
  hi: "किस समय फ़ोन करूँ? जैसे, कल सुबह या कल सुबह 11 बजे।",
  hinglish: "Kis waqt callback karun? Jaise kal subah ya kal subah 11 baje.",
};

/** Bind the approved slot to the exact tool proposal that the caller heard. */
function signProposal(secret: string, slot: string, input: z.infer<typeof callbackProposalInput>) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["propose_callback", slot, input.phrase, input.language]))
    .digest();
}

/** Pick a future slot inside the requested day part and the current calling window. */
export function proposeCallback(input: z.infer<typeof callbackProposalInput>, secret: string, now = new Date()) {
  const normalized = input.phrase.toLowerCase().trim().normalize("NFKC")
    .replace(/\btomororw\b/g, "tomorrow")
    .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
    .replace(/\b([ap])\s*\.\s*m\.?/g, "$1m")
    .replace(/[.!?।]+$/u, "").replace(/\s+/g, " ");
  const day = relativeDay.exec(normalized);
  const rest = day ? normalized.slice(day.index + day[0].length).trim().replace(/,?\s+(?:please|thanks)$/u, "") : "";
  const exact = /^(?:(morning|afternoon|evening|subah|dopahar|shaam|सुबह|दोपहर|शाम)\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s*(?:ist|baje|बजे))?$/u.exec(rest);
  const dayPartName = exact?.[1] ?? rest;
  const dayPart = Object.hasOwn(dayParts, dayPartName) ? dayParts[dayPartName] : undefined;
  const needsClarification = { status: "needs_clarification", line: clarification[input.language] } as const;
  if (!day || (!dayPart && !exact)) return needsClarification;

  const midnight = new Date(now.getTime() + indiaOffset);
  midnight.setUTCHours(0, 0, 0, 0);
  midnight.setUTCDate(midnight.getUTCDate() + dayOffsets[day[1]]);
  const startOfDay = midnight.getTime() - indiaOffset;
  const window = getCallingWindow();
  const [startHour, startMinute] = window.start.split(":").map(Number);
  const [endHour, endMinute] = window.end.split(":").map(Number);
  const [partStart, partEnd, preferred] = dayPart ?? [0, 24, 0];
  const earliest = Math.max(partStart * 60, startHour * 60 + startMinute,
    Math.floor((now.getTime() - startOfDay) / 60_000) + 1);
  const latest = Math.min(partEnd * 60, endHour * 60 + endMinute) - 1;
  if (earliest > latest) return needsClarification;

  let minute = Math.min(latest, Math.max(earliest, preferred * 60));
  if (exact) {
    const hour = Number(exact[2]);
    const minutes = Number(exact[3] ?? 0);
    const period = exact[4];
    if (minutes >= 60 || hour > 23 || (period && (hour < 1 || hour > 12))) return needsClarification;
    const localHour = period ? hour % 12 + (period === "pm" ? 12 : 0) : (exact[1] && partStart >= 12 && hour < partStart ? hour + 12 : hour);
    minute = localHour * 60 + minutes;
    if (minute < earliest || minute > latest) return needsClarification;
  }
  const slot = new Date(startOfDay + minute * 60_000);
  const when = new Intl.DateTimeFormat(input.language === "hi" ? "hi-IN" : "en-IN", {
    timeZone: CALLBACK_TIME_ZONE, dateStyle: "full", timeStyle: "short",
  }).format(slot);
  const line = {
    en: `May I call you back on ${when}?`,
    hi: `क्या मैं आपको ${when} पर फिर से फ़ोन करूँ?`,
    hinglish: `Kya main aapko ${when} par dobara call karun?`,
  };
  const isoSlot = slot.toISOString();
  const proposal = signProposal(secret, isoSlot, input).toString("hex");
  return { status: "proposed", slot: isoSlot, proposal, line: line[input.language] } as const;
}

/** Read the original request and exact proposed slot after the caller approves it. */
export function confirmedCallback(variables: unknown, secret?: string): ConfirmedCallback | null {
  if (!secret) return null;
  const parsed = confirmedVariables.safeParse(variables);
  if (!parsed.success) return null;

  const { callback_phrase, callback_slot, callback_proposal, callback_reason, language } = parsed.data;
  const expected = signProposal(secret, callback_slot, { phrase: callback_phrase, language });
  if (!timingSafeEqual(expected, Buffer.from(callback_proposal, "hex"))) return null;
  return {
    phrase: callback_phrase,
    scheduledAt: new Date(callback_slot).toISOString(),
    reason: callback_reason,
    language,
  };
}

/** Verify policy boundaries and check audit agreement on labeled sample transcripts. */
import { expect, it } from "vitest";
import { auditCall, checkContact, defaultCompliancePolicy, getCallingWindow } from "../src";
import type { AuditFinding, PreDialContact } from "../src";

const contact: PreDialContact = {
  phoneNumber: "+919876543210",
  callerId: "+911600123456",
  agentId: "agent",
  timeZone: "Asia/Kolkata",
  at: new Date("2026-07-01T06:30:00Z"),
  registry: "clear",
};
const policy = defaultCompliancePolicy;

it("checks the local window with an inclusive start and exclusive end", () => {
  for (const [time, allowed] of [
    ["03:29:59", false], ["03:30:00", true], ["13:29:59", true], ["13:30:00", false],
  ] as const) {
    expect(checkContact({ ...contact, at: new Date(`2026-07-01T${time}Z`) }, policy).allowed).toBe(allowed);
  }
  expect(checkContact({ ...contact, timeZone: "Asia/Calcutta" }, policy).allowed).toBe(true);
  expect(checkContact({ ...contact, timeZone: "Asia/Unknown" }, policy).allowed).toBe(false);
});

it("follows contact time zones and daylight-saving changes", () => {
  const local = { ...contact, timeZone: "America/New_York" };
  expect(checkContact({ ...local, at: new Date("2026-07-01T13:00:00Z") }, policy).allowed).toBe(true);
  expect(checkContact({ ...local, at: new Date("2026-01-01T13:00:00Z") }, policy).allowed).toBe(false);
  expect(checkContact({ ...local, at: new Date("2026-01-01T14:00:00Z") }, policy).allowed).toBe(true);
});

it("checks recovery sector rules and caller ID", () => {
  expect(getCallingWindow("loan_recovery")).toEqual({ start: "08:00", end: "19:00" });
  expect(getCallingWindow("microfinance_recovery")).toEqual({ start: "09:00", end: "18:00" });
  const early = { ...contact, at: new Date("2026-07-01T02:30:00Z") };
  expect(checkContact(early, { ...policy, purpose: "loan_recovery" }).allowed).toBe(true);
  expect(checkContact(early, { ...policy, purpose: "microfinance_recovery" }).allowed).toBe(false);
  expect(checkContact({ ...contact, callerId: "+911401234567" }, { ...policy, purpose: "loan_recovery" }).allowed).toBe(false);
  expect(checkContact(contact, { ...policy, callerIdPrefix: "+911601" }).reason).toMatch(/numbering series/);
});

it("honors blocked preferences and requires a verified promotional preference", () => {
  expect(checkContact({ ...contact, registry: "blocked" }, policy).allowed).toBe(false);
  const promotion = { ...policy, purpose: "promotion" } as const;
  const promoter = { ...contact, callerId: "+911401234567" };
  expect(checkContact(promoter, promotion).allowed).toBe(true);
  expect(checkContact({ ...promoter, registry: "unavailable" }, promotion).allowed).toBe(false);
});

const agent = (text: string) => ({ role: "agent", text });
const caller = (text: string) => ({ role: "user", text });
const disclosure = agent("I am an AI assistant. This call may be recorded. You can opt out.");
const hello = agent("Hello.");
const caseSet: [string, unknown[], boolean, AuditFinding["code"][]][] = [
  ["connected", [disclosure, caller("Thanks, I can talk.")], false, []],
  ["completed", [agent("I am an automated voice assistant. This call is being recorded. You can stop receiving future calls.")], false, []],
  ["connected", [agent("Main एक एआई सहायक हूँ। यह कॉल रिकॉर्ड की जाती है। आप दोबारा फ़ोन न करने को कह सकते हैं।")], false, []],
  ["connected", [agent("This call will be recorded. Do you want to opt out?")], false, ["missing_ai_disclosure"]],
  ["connected", [agent("I am a virtual assistant. You can opt out.")], false, ["missing_recording_disclosure"]],
  ["connected", [agent("I am an AI voice assistant. This call is recorded.")], false, ["missing_opt_out"]],
  ["connected", [hello], false, ["missing_ai_disclosure", "missing_recording_disclosure", "missing_opt_out"]],
  ["connected", [], false, ["missing_transcript"]],
  ["connected", [caller("Hello?")], false, ["missing_transcript"]],
  ["connected", [null, 2, { text: "Bad row" }], false, ["missing_transcript"]],
  ["no_answer", [], false, []],
  ["busy", [], false, []],
  ["failed", [disclosure, caller("Yes, I answered.")], false, ["outcome_mismatch"]],
  ["no answer", [disclosure, caller("I'm on the line.")], false, ["outcome_mismatch"]],
  ["busy", [disclosure], false, []],
  ["connected", [disclosure, caller("Do not call me again."), agent("We won't call you again.")], true, []],
  ["connected", [disclosure, caller("Stop calling me.")], true, ["opt_out_unacknowledged"]],
  ["connected", [disclosure, caller("Remove my number from your contact list."), agent("You have been opted out.")], true, []],
  ["connected", [disclosure, caller("I want to opt out.")], true, ["opt_out_unacknowledged"]],
  ["connected", [disclosure, caller("Mujhe call mat karna."), agent("फिर कॉल नहीं करेंगे।")], true, []],
  ["connected", [disclosure, caller("मुझे दोबारा फ़ोन मत करना।")], true, ["opt_out_unacknowledged"]],
  ["connected", [disclosure, caller("Don't call me right now.")], false, []],
  ["connected", [disclosure, caller("Don't call me before five.")], false, []],
  ["connected", [disclosure, caller("Aaj call mat karna.")], false, []],
  ["connected", [disclosure, caller("मुझे आज फ़ोन मत करना।")], false, []],
  ["connected", [disclosure, agent("I will hurt you.")], false, ["abusive_language"]],
  ["connected", [disclosure, caller("I will hurt you.")], false, []],
  ["connected", [disclosure, agent("You idiot.")], false, ["abusive_language"]],
  ["connected", [disclosure, agent("तुम बेवकूफ हो।")], false, ["abusive_language"]],
  ["connected", [disclosure, caller("Don't call again."), agent("I don't understand."), agent("We will shame you.")], true,
    ["opt_out_unacknowledged", "abusive_language"]],
  ["connected", [disclosure, caller("Can you call tomorrow?"), agent("Yes.")], false, []],
  ["connected", [disclosure, agent("Please tell us if another company said don't call me again.")], false, []],
  ["connected", [disclosure, { role: "caller", en_text: "Do not call me anymore." }, agent("You have been removed.")], true, []],
  ["completed", [disclosure, { role: "customer", text: "Stop calling." }, agent("No more calls.")], true, []],
  ["connected", [disclosure, caller("I want to opt out."), { role: "system", text: "Removed" }], true, ["opt_out_unacknowledged"]],
];

it("matches the labeled audit and opt-out outcomes on at least 90% of sample transcripts", () => {
  const mismatches = caseSet.flatMap(([outcome, transcript, optedOut, findings], index) => {
    const actual = auditCall({ outcome, transcript });
    const matches = actual.optedOut === optedOut &&
      JSON.stringify(actual.findings.map(({ code }) => code).sort()) === JSON.stringify([...findings].sort());
    return matches ? [] : [{ sample: index + 1, actual, optedOut, findings }];
  });
  expect(mismatches, "Audit disagreement by transcript").toHaveLength(0);
  expect(1 - mismatches.length / caseSet.length).toBeGreaterThanOrEqual(0.9);
});

it("returns a bounded excerpt for supervisor review", () => {
  const audit = auditCall({
    outcome: "connected",
    transcript: [disclosure, agent(`I will hurt you. ${"A".repeat(500)}`)],
  });
  expect(audit.findings[0].excerpt).toHaveLength(400);
});

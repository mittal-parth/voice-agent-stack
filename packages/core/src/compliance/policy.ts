/** Classify pre-dial requests against the workspace's calling policy. */
import { z } from "zod";
import type { CallingWindow, CompliancePolicy, CompliancePurpose, GateDecision, PreDialContact } from "../types";

const windows: Record<CompliancePurpose, CallingWindow> = {
  service: { start: "09:00", end: "19:00" },
  promotion: { start: "10:00", end: "19:00" },
  loan_recovery: { start: "08:00", end: "19:00" },
  microfinance_recovery: { start: "09:00", end: "18:00" },
};

/** Validate a named time zone before using it to evaluate a calling window. */
export function isContactTimeZone(value: string) {
  if (!/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en-IN", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const compliancePolicyInput = z.object({
  purpose: z.enum(["service", "promotion", "loan_recovery", "microfinance_recovery"]),
  defaultTimeZone: z.string().refine(isContactTimeZone),
  maxAttemptsPerDay: z.number().int().min(1).max(10),
  callerIdPrefix: z.string().regex(/^(?:\+[1-9]\d{1,14})?$/),
});

export const defaultCompliancePolicy: CompliancePolicy = {
  purpose: "service",
  defaultTimeZone: "Asia/Kolkata",
  maxAttemptsPerDay: 3,
  callerIdPrefix: "",
};

/** Return the local calling window. The closing minute is excluded. */
export function getCallingWindow(purpose: CompliancePurpose = "service"): CallingWindow {
  return windows[purpose];
}

/** Evaluate time, caller ID and provider preference before reserving a dispatch. */
export function checkContact(contact: PreDialContact, policy: CompliancePolicy): GateDecision {
  if (!isContactTimeZone(contact.timeZone) || Number.isNaN(contact.at.getTime())) {
    return { allowed: false, reason: "Contact time zone or call time is invalid" };
  }

  const { start, end } = getCallingWindow(policy.purpose);
  const localTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: contact.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(contact.at);
  if (localTime < start || localTime >= end) {
    return { allowed: false, reason: `Outside calling window (${start}–${end}, ${contact.timeZone})` };
  }

  const requiredPrefix = policy.purpose === "promotion" ? "+91140" :
    policy.purpose === "service" ? "" : "+911600";
  if ([requiredPrefix, policy.callerIdPrefix].some((prefix) => !contact.callerId.startsWith(prefix))) {
    return { allowed: false, reason: "Caller ID is outside the configured numbering series" };
  }
  if (contact.registry === "blocked") return { allowed: false, reason: "Blocked by the contact preference registry" };
  if (policy.purpose === "promotion" && contact.registry === "unavailable") {
    return { allowed: false, reason: "Promotional contact preferences could not be verified" };
  }
  return { allowed: true, reason: "Within calling policy" };
}

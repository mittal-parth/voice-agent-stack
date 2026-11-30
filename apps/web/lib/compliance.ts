/** Resolve the workspace and recipient policy before any outbound call is sent. */
import { checkContact, type CompliancePolicy, type GateSource, type PreDialContact } from "@canopy/core";
import type { ConsoleAgent } from "@canopy/db";
import type { repository } from "./canopy";

/** Allow synthetic registry and cohort requests only with the existing loopback Sarvam fixture. */
export function isComplianceFixture() {
  return process.env.NODE_ENV === "development" && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.CANOPY_TEST_SARVAM_ORIGIN ?? "");
}

/** Check the current policy and durably reserve a contact within its call budget. */
export async function gateOutboundContact(
  db: NonNullable<ReturnType<typeof repository>>,
  agent: ConsoleAgent,
  phoneNumber: string,
  source: GateSource,
  options?: { policy?: CompliancePolicy; timeZone?: string; reserve?: boolean; callerId?: string },
) {
  const policy = options?.policy ?? await db.getCompliancePolicy();
  const fixture = isComplianceFixture();
  const contact: PreDialContact = {
    agentId: agent.id,
    callerId: options?.callerId ?? agent.outbound_config?.agentPhoneNumber ?? "",
    phoneNumber,
    timeZone: options?.timeZone ?? await db.findContactTimeZone(phoneNumber) ?? policy.defaultTimeZone,
    at: new Date((fixture && process.env.CANOPY_TEST_COMPLIANCE_TIME) || Date.now()),
    registry: fixture ? phoneNumber === "+12025550129" ? "blocked" : "clear" : "unavailable",
  };
  return db.recordComplianceDecision(contact, policy, source, checkContact(contact, policy), options?.reserve ?? true);
}

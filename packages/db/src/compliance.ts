/** Store compliance decisions and evidence through the supervisor repository. */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  compliancePolicyInput, defaultCompliancePolicy, keypadConsentEvidence, type CallAudit, type CompliancePolicy, type GateDecision,
  type GateSource, type PreDialContact,
} from "@canopy/core";
import type { AuditedCall, DialList, DialListResult, DialListStatus, RecordedGateDecision } from "./types";

const policyKey = "compliance:policy";
const auditColumns = "call_id,findings,opted_out,calls!inner(id,phone_number,outcome,finished_at,transcript,gate_decision,agents!inner(name))";
const decisionColumns = "id,phone_number,source,allowed,reason,evaluated_at,time_zone,caller_id,registry,policy,reserved,agents!inner(name)";
const dialListColumns = "id,name,campaign_id,status,results,cohort_id,created_at";

/** Attach policy, audit, and dial-list operations to the server-side data client. */
export function createComplianceRepository(db: SupabaseClient) {
  return {
    async getCompliancePolicy(): Promise<CompliancePolicy> {
      const { data, error } = await db.from("settings").select("value").eq("key", policyKey).maybeSingle();
      if (error) throw new Error("Could not load the calling policy");
      return data ? compliancePolicyInput.parse(data.value) : defaultCompliancePolicy;
    },

    async saveCompliancePolicy(policy: CompliancePolicy) {
      const { error } = await db.from("settings").upsert({ key: policyKey, value: policy }, { onConflict: "key" });
      if (error) throw new Error("Could not save the calling policy");
    },

    async findContactTimeZone(number: string): Promise<string | null> {
      const { data, error } = await db.from("contacts").select("time_zone").eq("phone_number", number).maybeSingle();
      if (error) throw new Error("Could not load the contact time zone");
      return data?.time_zone ?? null;
    },

    /** Apply suppression and frequency limits while recording the result before a provider request. */
    async recordComplianceDecision(
      contact: PreDialContact, policy: CompliancePolicy, source: GateSource, decision: GateDecision, reserve: boolean,
    ): Promise<GateDecision> {
      const { data, error } = await db.rpc("record_compliance_decision", {
        p_agent: contact.agentId,
        p_phone: contact.phoneNumber,
        p_caller_id: contact.callerId,
        p_source: source,
        p_at: contact.at.toISOString(),
        p_time_zone: contact.timeZone,
        p_policy: policy,
        p_registry: contact.registry,
        p_allowed: decision.allowed,
        p_reason: decision.reason,
        p_reserve: reserve,
      }).single<{ id: string; allowed: boolean; reason: string }>();
      if (error) throw new Error("Could not record the pre-dial decision");
      return { decisionId: data.id, allowed: data.allowed, reason: data.reason };
    },

    /** Record an audit and any explicit opt-out exactly once for a stored call. */
    async recordCallAudit(callId: string, audit: CallAudit) {
      const { error } = await db.rpc("record_call_audit", {
        p_call: callId, p_version: audit.version, p_opted_out: audit.optedOut, p_findings: audit.findings,
      });
      if (error) throw new Error("Could not record the finished call audit");
    },

    async listComplianceDecisions(): Promise<RecordedGateDecision[]> {
      const { data, error } = await db.from("compliance_decisions")
        .select(decisionColumns)
        .order("evaluated_at", { ascending: false }).limit(40).overrideTypes<RecordedGateDecision[], { merge: false }>();
      if (error) throw new Error("Could not load recent gate decisions");
      return data;
    },

    /** Load the original pre-dial decision attached to a completed call. */
    async getComplianceDecision(id: string): Promise<RecordedGateDecision | null> {
      const { data, error } = await db.from("compliance_decisions").select(decisionColumns)
        .eq("id", id).maybeSingle().overrideTypes<RecordedGateDecision | null, { merge: false }>();
      if (error) throw new Error("Could not load the call’s pre-dial decision");
      return data;
    },

    async listFlaggedCalls(): Promise<AuditedCall[]> {
      const { data, error } = await db.from("call_audits").select(auditColumns)
        .or("findings.neq.[],opted_out.eq.true")
        .order("created_at", { ascending: false }).limit(25).overrideTypes<AuditedCall[], { merge: false }>();
      if (error) throw new Error("Could not load the compliance inbox");
      return data;
    },

    /** Open the requested audit even if the call had no findings. */
    async getCallAudit(callId: string): Promise<AuditedCall | null> {
      const { data, error } = await db.from("call_audits").select(auditColumns).eq("call_id", callId)
        .maybeSingle().overrideTypes<AuditedCall | null, { merge: false }>();
      if (error) throw new Error("Could not load the selected call audit");
      return data;
    },

    /** Read one call and its evidence without changing the immutable record. */
    async getCallEvidence(callId: string) {
      const { data, error } = await db.from("calls")
        .select("id,sarvam_call_id,phone_number,started_at,finished_at,outcome,transcript,gate_decision,takeover_segments,call_audits(version,findings,opted_out)")
        .eq("id", callId).maybeSingle();
      if (error) throw new Error("Could not load call evidence");
      if (!data) return null;

      const consent = data.sarvam_call_id.startsWith("bridge:") ? keypadConsentEvidence(data.transcript) : null;
      const evidence = consent ? { ...data, keypad_consent: consent } : data;
      const decisionId = (data.gate_decision as GateDecision | null)?.decisionId;
      if (!decisionId) return evidence;
      const decision = await db.from("compliance_decisions").select(
        "id,agent_id,caller_id,source,registry,time_zone,policy,allowed,reason,evaluated_at",
      ).eq("id", decisionId).maybeSingle();
      if (decision.error) throw new Error("Could not load the pre-dial evidence");
      return { ...evidence, pre_dial_evidence: decision.data };
    },

    /** Claim one upload so repeated form deliveries cannot submit a duplicate cohort. */
    async createDialList(id: string, name: string, agentId: string, campaignId: string) {
      const { data, error } = await db.from("dial_lists").upsert({
        id, name, agent_id: agentId, campaign_id: campaignId,
      }, { onConflict: "id", ignoreDuplicates: true }).select("id").maybeSingle();
      if (error) throw new Error("Could not save the dial list");
      return !!data;
    },

    async finishDialList(id: string, status: DialListStatus, results: DialListResult[], cohortId?: string) {
      const { error } = await db.from("dial_lists").update({ status, results, cohort_id: cohortId ?? null }).eq("id", id);
      if (error) throw new Error("Could not record the dial list results");
    },

    async getDialList(id: string): Promise<DialList | null> {
      const { data, error } = await db.from("dial_lists").select(dialListColumns)
        .eq("id", id).maybeSingle().overrideTypes<DialList, { merge: false }>();
      if (error) throw new Error("Could not load the dial list");
      return data;
    },

    async listDialLists(): Promise<DialList[]> {
      const { data, error } = await db.from("dial_lists").select(dialListColumns)
        .order("created_at", { ascending: false }).limit(20).overrideTypes<DialList[], { merge: false }>();
      if (error) throw new Error("Could not list dial lists");
      return data;
    },
  };
}

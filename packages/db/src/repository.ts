/** Server-side access to Canopy tables through Supabase's Data API. */
import { createClient } from "@supabase/supabase-js";
import { createComplianceRepository } from "./compliance";
import type { BridgeKeypadCommand, CallbackStatus, ConfirmedCallback, FinishedCall, OutboundAttempt, StoredCall } from "@canopy/core";
import type { AgentOutboundConfig, BridgeCallCompletion, BridgeCallJob, BridgeCallRequest, ConsoleAgent, ConsoleCall, OutboundReservation, QueuedCallback } from "./types";

import { createDocumentRepository } from "./documents";

export type * from "./types";

const agentIdPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const callbackColumns = "id,phrase,scheduled_at,reason,language,status,status_detail,calls!inner(agent_id,phone_number,sarvam_call_id,agents!inner(name))";
const agentColumns = "id,sarvam_agent_id,name,capabilities,outbound_config";

/** Build a stateless client for operations already authorized by Canopy. */
export function createCanopyRepository(url: string, secretKey: string) {
  const db = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return {
    ...createComplianceRepository(db),
    ...createDocumentRepository(db),

    /** Read one supervisor's encrypted OAuth connection. */
    async readMcpConnection(supervisorId: string): Promise<string | null> {
      const { data, error } = await db.from("oauth_tokens").select("encrypted_access_token")
        .eq("provider", `sarvam:${supervisorId}`).maybeSingle();
      if (error) throw new Error("Could not retrieve the Sarvam connection");
      return data?.encrypted_access_token ?? null;
    },

    /** Keep the OAuth connection encrypted at rest. */
    async writeMcpConnection(supervisorId: string, encrypted: string, expiresAt: string | null) {
      const { error } = await db.from("oauth_tokens").upsert({
        provider: `sarvam:${supervisorId}`, encrypted_access_token: encrypted, expires_at: expiresAt,
      }, { onConflict: "provider" });
      if (error) throw new Error("Could not save the Sarvam connection");
    },

    /** Return agents linked to the console. */
    async listAgents(): Promise<ConsoleAgent[]> {
      const { data, error } = await db.from("agents").select(agentColumns).order("name");
      if (error) throw new Error("Could not list linked agents");
      return data as ConsoleAgent[];
    },

    /** Link a Sarvam agent and remember the committed version and telephony settings. */
    async linkAgent(name: string, sarvamAgentId: string, outbound: AgentOutboundConfig) {
      const { error } = await db.from("agents").upsert({
        name, sarvam_agent_id: sarvamAgentId, outbound_config: outbound,
      }, { onConflict: "sarvam_agent_id" });
      if (error) throw new Error("Could not link the agent");
    },

    /** Return the linked agent selected by a supervisor. */
    async getAgent(id: string): Promise<ConsoleAgent | null> {
      if (!agentIdPattern.test(id)) return null;
      const { data, error } = await db.from("agents").select(agentColumns).eq("id", id).maybeSingle();
      if (error) throw new Error("Could not find the linked agent");
      return data as ConsoleAgent | null;
    },

    /** Save a capability selection independently of the provider installation. */
    async setAgentCapabilities(id: string, capabilities: Record<string, boolean>) {
      const { error } = await db.from("agents").update({ capabilities }).eq("id", id);
      if (error) throw new Error("Could not save capabilities");
    },

    /** Return the capability installations confirmed by Canopy. */
    async listInstallations(): Promise<Set<string>> {
      const { data, error } = await db.from("settings").select("key").like("key", "sarvam-installed:%");
      if (error) throw new Error("Could not list capability installations");
      return new Set(data.map(({ key }) => key.slice("sarvam-installed:".length)));
    },

    /** Remember the draft installation independently of the enable switch. */
    async markCapabilityInstalled(agentId: string, capabilityId: string) {
      const { error } = await db.from("settings").upsert({
        key: `sarvam-installed:${agentId}:${capabilityId}`, value: { at: new Date().toISOString() },
      }, { onConflict: "key" });
      if (error) throw new Error("Could not record the installed capability");
    },

    /** Return recent finished calls for the overview. */
    async listCalls(): Promise<ConsoleCall[]> {
      const { data, error } = await db.from("calls")
        .select("id,sarvam_call_id,sarvam_interaction_id,agent_id,outcome,phone_number,finished_at,transcript")
        .order("finished_at", { ascending: false })
        .limit(30);
      if (error) throw new Error("Could not list finished calls");
      return data as ConsoleCall[];
    },

    /** Preserve the caller's approved slot once, even if Sarvam redelivers the finished call. */
    async enqueueCallback(sourceCallId: string, callback: ConfirmedCallback) {
      const { error } = await db.from("callbacks").upsert({
        source_call_id: sourceCallId,
        phrase: callback.phrase,
        scheduled_at: callback.scheduledAt,
        reason: callback.reason,
        language: callback.language,
      }, { onConflict: "source_call_id", ignoreDuplicates: true });
      if (error) throw new Error("Could not save the confirmed callback");
    },

    /** List the callback queue with the original contact and agent. */
    async listCallbacks(): Promise<QueuedCallback[]> {
      const { data, error } = await db.from("callbacks").select(callbackColumns)
        .order("scheduled_at", { ascending: false }).limit(100);
      if (error) throw new Error("Could not list callbacks");
      return data as unknown as QueuedCallback[];
    },

    /** Surface interrupted submissions for review without risking a duplicate dial. */
    async expireCallbackClaims(cutoff: string) {
      const { error } = await db.from("callbacks").update({
        status: "needs_review", status_detail: "Dispatch was interrupted",
      }).eq("status", "dispatching").lt("claimed_at", cutoff);
      if (error) throw new Error("Could not recover interrupted callback claims");
    },

    /** Read due work in slot order, with a bounded batch per scheduler run. */
    async listDueCallbacks(now: string): Promise<QueuedCallback[]> {
      const { data, error } = await db.from("callbacks").select(callbackColumns)
        .eq("status", "queued").lte("scheduled_at", now).order("scheduled_at").order("id").limit(10);
      if (error) throw new Error("Could not list due callbacks");
      return data as unknown as QueuedCallback[];
    },

    /** Claim a due callback once across overlapping scheduler runs. */
    async claimCallback(id: string, now: string) {
      const { data, error } = await db.from("callbacks").update({ status: "dispatching", claimed_at: now })
        .eq("id", id).eq("status", "queued").lte("scheduled_at", now).select("id").maybeSingle();
      if (error) throw new Error("Could not claim the callback");
      return data !== null;
    },

    /** Record what happened during dispatch without requeuing an uncertain provider submission. */
    async finishCallbackDispatch(
      id: string,
      status: Exclude<CallbackStatus, "queued" | "dispatching">,
      detail: string | null,
      attemptId: string | null = null,
    ) {
      const { error } = await db.from("callbacks").update({
        status, status_detail: detail, attempt_id: attemptId,
      }).eq("id", id).eq("status", "dispatching");
      if (error) throw new Error("Could not record the callback dispatch");
    },

    /** Reserve a private callback URL before submitting an outbound attempt. */
    async reserveOutbound(token: string, attempt: OutboundAttempt) {
      const { error } = await db.from("call_events").insert({
        id: token, kind: "outbound_requested", sarvam_call_id: token, data: attempt,
      });
      if (error) throw new Error("Could not reserve the outbound callback");
    },

    /** Bind a reserved callback to the attempt actually returned by Sarvam. */
    async bindOutbound(token: string, attemptId: string): Promise<OutboundReservation> {
      const { data, error } = await db.from("call_events").update({ sarvam_call_id: attemptId })
        .eq("id", token).eq("kind", "outbound_requested").eq("sarvam_call_id", token)
        .select("data").single();
      if (error) throw new Error("Could not bind the outbound attempt");
      return data.data as OutboundReservation;
    },

    /** Keep an early result until the create request returns its authoritative attempt ID. */
    async bufferOutboundCallback(token: string, attempt: OutboundAttempt, earlyCallback: FinishedCall) {
      const { error } = await db.from("call_events").update({ data: { ...attempt, earlyCallback } })
        .eq("id", token).eq("kind", "outbound_requested").eq("sarvam_call_id", token);
      if (error) throw new Error("Could not hold the early callback");
    },

    /** Discard the buffered payload once processing no longer needs it. */
    async clearOutboundCallback(token: string, attempt: OutboundAttempt) {
      const { sarvamAgentId, phoneNumber, gateDecision } = attempt;
      const { error } = await db.from("call_events").update({ data: { sarvamAgentId, phoneNumber, gateDecision } })
        .eq("id", token).eq("kind", "outbound_requested");
      if (error) throw new Error("Could not clear the early callback");
    },

    /** Find the trusted outbound details associated with an unexpired callback URL. */
    async findOutbound(token: string) {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data, error } = await db.from("call_events").select("sarvam_call_id,data")
        .eq("id", token).eq("kind", "outbound_requested").gte("occurred_at", cutoff).maybeSingle();
      if (error) throw new Error("Could not verify the outbound callback");
      return data ? {
        attempt: data.data as OutboundReservation,
        attemptId: data.sarvam_call_id === token ? null : data.sarvam_call_id as string,
      } : null;
    },

    /** Persist an allowed Call now before handing it off to the bridge worker. */
    async queueBridgeCall(id: string, request: BridgeCallRequest) {
      const { error } = await db.from("call_events").insert({
        id, kind: "bridge_requested", sarvam_call_id: `bridge:${id}`, data: request,
      });
      if (error) throw new Error("Could not queue the bridge call");
    },

    /** Give an eligible call to one worker even when multiple workers poll at once. */
    async claimBridgeCall(): Promise<BridgeCallJob | null> {
      const { data: next, error } = await db.from("call_events").select("id")
        .eq("kind", "bridge_requested")
        .order("occurred_at").order("id").limit(1).maybeSingle();
      if (error) throw new Error("Could not find a queued bridge call");
      if (!next) return null;
      const claim = await db.from("call_events").update({ kind: "bridge_claimed" })
        .eq("id", next.id).eq("kind", "bridge_requested").select("data").maybeSingle();
      if (claim.error) throw new Error("Could not claim the bridge call");
      return claim.data ? { id: next.id, request: claim.data.data as BridgeCallRequest } : null;
    },

    /** Return only jobs already assigned to the bridge and their first accepted result. */
    async findBridgeCall(id: string) {
      const { data, error } = await db.from("call_events").select("kind,data")
        .eq("id", id).in("kind", ["bridge_claimed", "bridge_finished"]).maybeSingle();
      if (error) throw new Error("Could not find the bridge call");
      if (!data) return null;
      return data.kind === "bridge_finished"
        ? { completion: data.data as BridgeCallCompletion }
        : { request: data.data as BridgeCallRequest };
    },

    /** Save the first callback the supervisor confirmed with the caller. */
    async confirmBridgeCallback(id: string, request: BridgeCallRequest, variables: Record<string, unknown>) {
      const update = db.from("call_events").update({
        data: { ...request, supervisorCallback: variables, callbackRevision: crypto.randomUUID() },
      }).eq("id", id).eq("kind", "bridge_claimed").is("data->>supervisorCallback", null);
      if (request.callbackRevision) update.eq("data->>callbackRevision", request.callbackRevision);
      else update.is("data->>callbackRevision", null);
      const { data, error } = await update.select("id").maybeSingle();
      if (error) throw new Error("Could not confirm the bridge callback");
      return Boolean(data);
    },

    /** Persist a proposal, approval or cancellation only while the source call is open. */
    async updateBridgeAgentCallback(id: string, request: BridgeCallRequest, agentCallback: BridgeCallRequest["agentCallback"]) {
      const update = db.from("call_events").update({
        data: { ...request, supervisorCallback: undefined, agentCallback, callbackRevision: crypto.randomUUID() },
      }).eq("id", id).eq("kind", "bridge_claimed");
      if (request.callbackRevision) update.eq("data->>callbackRevision", request.callbackRevision);
      else update.is("data->>callbackRevision", null);
      const { data, error } = await update.select("id").maybeSingle();
      if (error) throw new Error("Could not save the agent’s callback");
      return Boolean(data);
    },

    /** Record whether the caller's latest turn explicitly accepted the open offer. */
    async recordBridgeCallbackAnswer(callId: string, proposal: string, at: string, accepted: boolean) {
      const { error } = await db.from("call_events").insert({
        sarvam_call_id: `bridge:${callId}`, kind: "bridge_callback_answer", data: { proposal, at, accepted },
      });
      if (error) throw new Error("Could not record the caller's answer");
    },

    /** Read the newest caller turn, including explicit revisions or refusals. */
    async bridgeCallbackAccepted(callId: string, proposal: string) {
      const { data, error } = await db.from("call_events").select("data")
        .eq("sarvam_call_id", `bridge:${callId}`).eq("kind", "bridge_callback_answer")
        .eq("data->>proposal", proposal).order("data->>at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("Could not verify the caller's answer");
      return data?.data.accepted === true;
    },

    /** Queue one short-lived operation for the worker that owns the active call. */
    async queueBridgeKeypad(callId: string, command: BridgeKeypadCommand) {
      const { error } = await db.from("call_events").insert({
        id: command.id, sarvam_call_id: `bridge:${callId}`, kind: "keypad_requested", data: command,
      });
      if (error) throw new Error("Could not queue the keypad operation");
    },

    /** Claim a pending command once and discard commands whose tool request has expired. */
    async claimBridgeKeypad(callId: string) {
      const now = new Date().toISOString();
      const { data: next, error } = await db.from("call_events").select("id")
        .eq("sarvam_call_id", `bridge:${callId}`).eq("kind", "keypad_requested").gt("data->>deadline", now)
        .order("occurred_at").order("id").limit(1).maybeSingle();
      if (error) throw new Error("Could not find a queued keypad operation");
      if (!next) return null;
      const claim = await db.from("call_events").update({ kind: "keypad_claimed" })
        .eq("id", next.id).eq("kind", "keypad_requested").select("data").maybeSingle();
      if (claim.error) throw new Error("Could not claim the keypad operation");
      return claim.data ? claim.data.data as BridgeKeypadCommand : null;
    },

    /** Record only the tool outcome and preserve the first worker response. */
    async finishBridgeKeypad(callId: string, id: string, ok: boolean) {
      const { error } = await db.from("call_events").update({ kind: "keypad_finished", data: { ok } })
        .eq("sarvam_call_id", `bridge:${callId}`).eq("id", id).eq("kind", "keypad_claimed");
      if (error) throw new Error("Could not record the keypad outcome");
    },

    /** Return the outcome to the waiting tool request. */
    async getBridgeKeypadResult(callId: string, id: string): Promise<boolean | null> {
      const { data, error } = await db.from("call_events").select("data")
        .eq("sarvam_call_id", `bridge:${callId}`).eq("id", id).eq("kind", "keypad_finished").maybeSingle();
      if (error) throw new Error("Could not read the keypad outcome");
      return data ? data.data.ok === true : null;
    },

    /** Seal the first completion so retries always use the same immutable data. */
    async sealBridgeCall(id: string, completion: BridgeCallCompletion) {
      const update = db.from("call_events").update({ kind: "bridge_finished", data: completion })
        .eq("id", id).eq("kind", "bridge_claimed");
      // A concurrent callback confirmation must be read before the call is sealed.
      if (completion.request.callbackRevision) update.eq("data->>callbackRevision", completion.request.callbackRevision);
      else update.is("data->>callbackRevision", null);
      const { data, error } = await update.select("data").maybeSingle();
      if (error) throw new Error("Could not seal the bridge result");
      return data ? data.data as BridgeCallCompletion : null;
    },

    /** Insert a completed call once and return the record after a retry as well. */
    async saveFinishedCall(call: FinishedCall, gateDecision: StoredCall["gateDecision"]): Promise<StoredCall | null> {
      const agent = await db.from("agents").select("id").eq("sarvam_agent_id", call.sarvamAgentId).maybeSingle();
      if (agent.error) throw new Error("Could not resolve the call's agent");
      if (!agent.data) return null;

      const write = await db.from("calls").upsert({
        sarvam_call_id: call.sarvamCallId,
        sarvam_interaction_id: call.interactionId,
        agent_id: agent.data.id,
        phone_number: call.phoneNumber,
        started_at: call.startedAt,
        finished_at: call.finishedAt,
        outcome: call.outcome,
        transcript: call.transcript,
        variables: call.variables,
        gate_decision: gateDecision,
      }, { onConflict: "sarvam_call_id", ignoreDuplicates: true });
      if (write.error) throw new Error("Could not store the finished call");

      const { data, error } = await db.from("calls")
        .select("id,sarvam_call_id,sarvam_interaction_id,phone_number,started_at,finished_at,outcome,transcript,variables,gate_decision")
        .eq("sarvam_call_id", call.sarvamCallId).single();
      if (error) throw new Error("Could not read the stored call");
      return {
        id: data.id,
        sarvamCallId: data.sarvam_call_id,
        sarvamAgentId: call.sarvamAgentId,
        phoneNumber: data.phone_number,
        startedAt: data.started_at,
        finishedAt: data.finished_at,
        outcome: data.outcome,
        transcript: data.transcript,
        variables: data.variables,
        interactionId: data.sarvam_interaction_id,
        gateDecision: data.gate_decision,
      };
    },
  };
}

"use server";

/** Console actions for supervisor sessions, agent linking and outbound calls. */
import { randomUUID } from "node:crypto";
import { capabilities, phoneNumber } from "@canopy/core";
import { createMcpAgent, installMcpCapability, type SarvamOAuthState } from "@canopy/sarvam";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAuthClient, requireSupervisor } from "../../lib/auth";
import { repository, voiceAgents } from "../../lib/canopy";
import { gateOutboundContact } from "../../lib/compliance";
import { outboundWebhook, sendOutbound } from "../../lib/outbound";
import { connectionExpiry, oauthKey, openConnection, sealConnection } from "../../lib/sarvam-connect";

export async function signOut() {
  const supabase = await createAuthClient();
  const result = await supabase?.auth.signOut({ scope: "local" });
  if (result?.error) redirect("/?error=sign-out");
  redirect("/sign-in");
}

/** Link an existing agent using its committed version and outbound connection details. */
export async function linkAgent(form: FormData) {
  await requireSupervisor();
  const db = repository();
  if (!db) redirect("/agents?error=storage");
  const input = Object.fromEntries(form);
  const version = Number(input.version);
  const callerId = phoneNumber.safeParse(input.callerId);
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 120 ||
      typeof input.agentId !== "string" || !input.agentId.trim() || input.agentId.length > 160 ||
      typeof input.connectionId !== "string" || !input.connectionId.trim() || input.connectionId.length > 160 ||
      !Number.isSafeInteger(version) || version < 1 || !callerId.success) {
    redirect("/agents?error=invalid-agent");
  }
  await db.linkAgent(input.name.trim(), input.agentId.trim(), {
    appVersion: version,
    connectionId: input.connectionId.trim(),
    agentPhoneNumber: callerId.data,
  });
  revalidatePath("/agents");
  redirect("/agents?linked=1");
}

/** Store the capabilities a supervisor wants installed for one agent. */
export async function saveCapabilities(form: FormData) {
  await requireSupervisor();
  const db = repository();
  const agentId = form.get("agentId");
  if (!db) redirect("/agents?error=storage");
  if (typeof agentId !== "string" || !await db.getAgent(agentId)) redirect("/agents?error=invalid-agent");

  const selected = new Set(form.getAll("capabilities"));
  await db.setAgentCapabilities(agentId, Object.fromEntries(
    [...capabilities.keys()].map((id) => [id, selected.has(id)]),
  ));
  revalidatePath("/agents");
  redirect("/agents?saved=1");
}

/** Screen the recipient before queuing one outbound call. */
export async function callNow(form: FormData) {
  await requireSupervisor();
  const db = repository();
  const bridgeEnabled = Boolean(process.env.CANOPY_BRIDGE_SECRET || process.env.CANOPY_BRIDGE_CALLER_ID);
  const bridgeCallerId = phoneNumber.safeParse(process.env.CANOPY_BRIDGE_CALLER_ID);
  const sarvam = bridgeEnabled ? null : voiceAgents();
  const callback = bridgeEnabled ? null : outboundWebhook();
  if (!db || (bridgeEnabled ? !process.env.CANOPY_BRIDGE_SECRET || !bridgeCallerId.success : !sarvam || !callback)) {
    redirect("/?error=call-config");
  }

  const agentId = form.get("agentId");
  const recipient = phoneNumber.safeParse(form.get("phoneNumber"));
  if (typeof agentId !== "string" || !recipient.success) redirect("/?error=invalid-call");
  const agent = await db.getAgent(agentId);
  if (!agent?.outbound_config) redirect("/?error=invalid-call");

  const dialBy = new Date(Date.now() + 60_000).toISOString();
  const gateDecision = await gateOutboundContact(db, agent, recipient.data, "call_now", {
    callerId: bridgeEnabled ? bridgeCallerId.data : undefined,
  }).catch(() => null);
  if (!gateDecision) redirect("/?error=call-config");
  if (!gateDecision.allowed) redirect("/?error=blocked");
  try {
    if (bridgeEnabled && bridgeCallerId.success) {
      await db.queueBridgeCall(randomUUID(), {
        sarvamAgentId: agent.sarvam_agent_id, appVersion: agent.outbound_config.appVersion,
        phoneNumber: recipient.data, callerId: bridgeCallerId.data, gateDecision, dialBy,
        ...(agent.capabilities.keypad ? { keypad: true } : {}),
      });
    } else if (sarvam && callback) {
      await sendOutbound(db, sarvam, callback, agent, recipient.data, gateDecision);
    }
  } catch {
    redirect("/?error=call-unconfirmed");
  }

  redirect("/?queued=1");
}

/** Create a Sarvam draft from the connected workspace's voice template. */
export async function createAgentDraft(form: FormData) {
  const supervisor = await requireSupervisor();
  const db = repository();
  const key = oauthKey();
  const name = form.get("name");
  if (!db || !key || typeof name !== "string" || !name.trim() || name.length > 120) {
    redirect("/agents?error=mcp-create");
  }

  let id: string;
  try {
    const sealed = await db.readMcpConnection(supervisor.sub);
    if (!sealed) throw new Error("Sarvam is not connected");
    const connection = openConnection<SarvamOAuthState>(sealed, key, supervisor.sub);
    const previousToken = connection.tokens?.access_token;
    id = await createMcpAgent(connection, name.trim());
    if (connection.tokens?.access_token !== previousToken) {
      await db.writeMcpConnection(supervisor.sub, sealConnection(connection, key, supervisor.sub), connectionExpiry(connection));
    }
  } catch {
    redirect("/agents?error=mcp-create");
  }
  redirect(`/agents?draft=${encodeURIComponent(id)}`);
}

/** Apply a selected capability's track-owned configuration to the Sarvam draft. */
export async function installCapability(form: FormData) {
  const supervisor = await requireSupervisor();
  const db = repository();
  const key = oauthKey();
  const agentId = form.get("agentId");
  const capabilityId = form.get("capabilityId");
  if (!db || !key || typeof agentId !== "string" || typeof capabilityId !== "string") {
    redirect("/agents?error=mcp-install");
  }

  const agent = await db.getAgent(agentId);
  const manifest = capabilities.get(capabilityId)?.sarvam;
  if (!agent?.capabilities[capabilityId] || !manifest || (!manifest.draftPatch && !manifest.tools.length)) {
    redirect("/agents?error=mcp-install");
  }
  try {
    const sealed = await db.readMcpConnection(supervisor.sub);
    if (!sealed) throw new Error("Sarvam is not connected");
    const connection = openConnection<SarvamOAuthState>(sealed, key, supervisor.sub);
    const previousToken = connection.tokens?.access_token;
    await installMcpCapability(connection, agent.sarvam_agent_id, manifest.tools, manifest.draftPatch);
    await db.markCapabilityInstalled(agentId, capabilityId);
    if (connection.tokens?.access_token !== previousToken) {
      await db.writeMcpConnection(supervisor.sub, sealConnection(connection, key, supervisor.sub), connectionExpiry(connection));
    }
  } catch {
    redirect("/agents?error=mcp-install");
  }
  redirect(`/agents?installed=${encodeURIComponent(capabilityId)}`);
}

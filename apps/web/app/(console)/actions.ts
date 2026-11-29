"use server";

/** Console actions for supervisor sessions, agent linking and outbound calls. */
import { randomUUID } from "node:crypto";
import { checkContact, capabilities, dispatchFinishedCall, phoneNumber } from "@canopy/core";
import { createMcpAgent, installMcpCapability, type SarvamOAuthState } from "@canopy/sarvam";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAuthClient, requireSupervisor } from "../../lib/auth";
import { repository, voiceAgents } from "../../lib/canopy";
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

/** Queue one outbound attempt and bind its callback to Sarvam's attempt ID. */
export async function callNow(form: FormData) {
  await requireSupervisor();
  const db = repository();
  const sarvam = voiceAgents();
  const publicOrigin = process.env.CANOPY_PUBLIC_URL;
  if (!db || !sarvam || !publicOrigin) redirect("/?error=call-config");

  const callback = new URL("/api/webhooks/sarvam", publicOrigin);
  const local = process.env.NODE_ENV === "development" && callback.hostname === "127.0.0.1";
  if (callback.protocol !== "https:" && !local) redirect("/?error=call-config");

  const agentId = form.get("agentId");
  const recipient = phoneNumber.safeParse(form.get("phoneNumber"));
  if (typeof agentId !== "string" || !recipient.success) redirect("/?error=invalid-call");
  const agent = await db.getAgent(agentId);
  if (!agent?.outbound_config) redirect("/?error=invalid-call");

  const gateDecision = checkContact({ agentId: agent.id, phoneNumber: recipient.data });
  if (!gateDecision.allowed) redirect("/?error=blocked");
  const token = randomUUID();
  await db.reserveOutbound(token, {
    sarvamAgentId: agent.sarvam_agent_id,
    phoneNumber: recipient.data,
    gateDecision,
  });
  callback.searchParams.set("token", token);

  try {
    const { attempt_id } = await sarvam.createOutboundCall({
      app_config: {
        app_id: agent.sarvam_agent_id,
        app_version: agent.outbound_config.appVersion,
        connection_config: {
          connection_id: agent.outbound_config.connectionId,
          agent_phone_number: agent.outbound_config.agentPhoneNumber,
        },
      },
      user_config: { user_phone_number: recipient.data },
      webhook_config: { url: callback.toString() },
    });
    if (typeof attempt_id !== "string" || !attempt_id) throw new Error("Missing Sarvam attempt ID");
    const reservation = await db.bindOutbound(token, attempt_id);
    if (reservation.earlyCallback?.sarvamCallId === attempt_id) {
      const stored = await db.saveFinishedCall(reservation.earlyCallback, reservation.gateDecision);
      if (stored) await dispatchFinishedCall(stored);
    }
    if (reservation.earlyCallback) await db.clearOutboundCallback(token, reservation);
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

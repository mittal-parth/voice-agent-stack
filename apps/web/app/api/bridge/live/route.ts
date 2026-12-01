/** Discover answered bridge calls and issue room-scoped, subscribe-only supervisor credentials. */
import { randomUUID } from "node:crypto";
import { callbackProposalInput, canUploadDocument, confirmedCallback, documentCallInput, keypadToolInput,
  proposeCallback, type LiveBridgeCall } from "@canopy/core";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { createAuthClient } from "../../../../lib/auth";
import { repository } from "../../../../lib/canopy";
import { documentUploadUrl, requestBill } from "../../../../lib/documents";
import { runBridgeKeypad } from "../../../../lib/keypad";

const bridgeRoom = /^canopy-bridge-([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
const noStore = { "Cache-Control": "private, no-store" };
export const maxDuration = 30;

/** Require the same non-anonymous session as the console before returning call data or a token. */
async function liveCalls(joinId?: string, request?: Request) {
  const auth = await createAuthClient();
  const session = await auth?.auth.getClaims();
  if (session?.error || !session?.data?.claims.sub || session.data.claims.is_anonymous) {
    return new Response(null, { status: 401, headers: noStore });
  }
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
  const db = repository();
  if (!url || !key || !secret || !db) {
    return joinId ? new Response(null, { status: 503, headers: noStore }) : Response.json([], { headers: noStore });
  }
  try {
    const service = new RoomServiceClient(url.replace(/^ws/, "http"), key, secret, { requestTimeout: 4 });
    const rooms = await service.listRooms(joinId ? [`canopy-bridge-${joinId}`] : undefined);
    const active = rooms.flatMap(({ name, metadata, numParticipants }) => {
      const id = bridgeRoom.exec(name)?.[1];
      if (!id || numParticipants < 2 || !metadata.startsWith("canopy-live:")) return [];
      const raw = metadata.slice("canopy-live:".length);
      let startedAt = raw;
      let interactionId: unknown;
      if (raw.startsWith("{")) {
        try {
          const details = JSON.parse(raw);
          startedAt = details.startedAt;
          interactionId = details.interactionId;
        } catch {
          return [];
        }
      }
      return typeof startedAt === "string" && Number.isFinite(Date.parse(startedAt))
        ? [{ id, name, startedAt, interactionId }] : [];
    });
    if (joinId) {
      const room = active.find(({ id }) => id === joinId);
      const job = room && await db.findBridgeCall(room.id);
      if (!room || !job?.request) return new Response(null, { status: 404, headers: noStore });
      // Next.js supplies a stream even for a bodyless Listen POST.
      if (request?.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json") {
        const input = await request.json().catch(() => null);
        const respond = (body: object, status = 200) => Response.json(body, { status, headers: noStore });
        if (input?.action === "keypad" && job.request.keypad) {
          const keypad = keypadToolInput("request_keypad_consent", { call_id: room.id, language: input.language });
          if (!keypad) return respond({ error: "Choose a supported keypad language." }, 400);
          return respond({ ok: await runBridgeKeypad(db, room.id, keypad.operation, request.signal) });
        }
        if (input?.action === "bill" && job.request.documents) {
          const interaction = documentCallInput.safeParse({ interaction_id: room.interactionId });
          if (!interaction.success) return respond({ error: "Wait for the agent to connect and try again." }, 409);
          const bill = await requestBill(db, interaction.data.interaction_id);
          if (!bill) return respond({ error: "Bill uploads are unavailable." }, 503);
          const upload = canUploadDocument(bill.status, bill.expires_at) ? documentUploadUrl(bill.id) : null;
          return respond({ documentId: bill.id, uploadUrl: upload?.href ?? null });
        }
        if ((input?.action === "propose_callback" || input?.action === "confirm_callback") && job.request.callbacks) {
          const secret = process.env.CANOPY_TOOL_SECRET;
          if (!secret) return respond({ error: "Callback scheduling is unavailable." }, 503);
          if (input.action === "propose_callback") {
            const proposal = callbackProposalInput.safeParse(input);
            return proposal.success ? respond(proposeCallback(proposal.data, secret))
              : respond({ error: "Enter the caller’s requested time." }, 400);
          }
          if (job.request.supervisorCallback) return respond({ status: "confirmed" });
          const variables = {
            callback_requested: true, callback_phrase: input.phrase, callback_slot: input.slot,
            callback_proposal: input.proposal, callback_reason: input.reason, language: input.language,
          };
          const callback = confirmedCallback(variables, secret);
          if (!callback || Date.parse(callback.scheduledAt) <= Date.now()) {
            return respond({ error: "Get a new callback slot and confirm it with the caller." }, 400);
          }
          if (!await db.confirmBridgeCallback(room.id, job.request, variables)) {
            return respond({ error: "The call changed while confirming. Check the callback queue." }, 409);
          }
          return respond({ status: "confirmed" });
        }
        return respond({ error: "This control is unavailable for this call." }, 400);
      }
      const token = new AccessToken(key, secret, {
        identity: `canopy-supervisor-${session.data.claims.sub}-${randomUUID()}`, ttl: "2m",
      });
      token.addGrant({
        room: room.name, roomJoin: true, canSubscribe: true, canPublish: false,
        canPublishData: true, canUpdateOwnMetadata: false,
      });
      return Response.json({ url, token: await token.toJwt() }, { headers: noStore });
    }
    const agents = active.length ? await db.listAgents() : [];
    const calls = await Promise.all(active.map(async ({ id, startedAt }): Promise<LiveBridgeCall | null> => {
      const job = await db.findBridgeCall(id);
      if (!job?.request) return null;
      return {
        id, startedAt, caller: job.request.phoneNumber.slice(-4),
        agent: agents.find((agent) => agent.sarvam_agent_id === job.request?.sarvamAgentId)?.name ?? "Agent",
        keypad: job.request.keypad, documents: job.request.documents, callbacks: job.request.callbacks,
      };
    }));
    return Response.json(calls.filter(Boolean), { headers: noStore });
  } catch {
    return new Response(null, { status: 503, headers: noStore });
  }
}

export async function GET() {
  return liveCalls();
}

export async function POST(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !bridgeRoom.test(`canopy-bridge-${id}`)) return new Response(null, { status: 400, headers: noStore });
  return liveCalls(id, request);
}

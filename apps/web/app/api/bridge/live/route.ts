/** Discover answered bridge calls and issue room-scoped, subscribe-only supervisor credentials. */
import { randomUUID } from "node:crypto";
import type { LiveBridgeCall } from "@canopy/core";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { createAuthClient } from "../../../../lib/auth";
import { repository } from "../../../../lib/canopy";

const bridgeRoom = /^canopy-bridge-([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
const noStore = { "Cache-Control": "private, no-store" };

/** Require the same non-anonymous session as the console before returning call data or a token. */
async function liveCalls(joinId?: string) {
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
      const startedAt = metadata.startsWith("canopy-live:") ? metadata.slice("canopy-live:".length) : "";
      return id && numParticipants >= 2 && Number.isFinite(Date.parse(startedAt)) ? [{ id, name, startedAt }] : [];
    });
    if (joinId) {
      const room = active.find(({ id }) => id === joinId);
      const job = room && await db.findBridgeCall(room.id);
      if (!room || !job?.request) return new Response(null, { status: 404, headers: noStore });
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
  return liveCalls(id);
}

/** Claim Call now jobs and accept completed calls from the voice worker. */
import { isToolAuthorized, normalizeFinishedCall } from "@canopy/core";
import { repository } from "../../../../lib/canopy";
import { recordFinishedCall } from "../../../../lib/outbound";

const jobId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const maxBytes = 1_000_000;

/** Give the worker a fresh job after the pre-dial gate has allowed it. */
export async function POST(request: Request) {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_BRIDGE_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const db = repository();
  if (!db) return new Response(null, { status: 503 });
  const job = await db.claimBridgeCall();
  return job ? Response.json(job, { headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: 204 });
}

/** Persist and apply the first completion, including when a worker retries delivery. */
export async function PUT(request: Request) {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_BRIDGE_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !jobId.test(id)) return new Response(null, { status: 400 });
  if (Number(request.headers.get("content-length")) > maxBytes) return new Response(null, { status: 413 });
  const body = await request.arrayBuffer();
  if (body.byteLength > maxBytes) return new Response(null, { status: 413 });
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return new Response(null, { status: 400 });

  const db = repository();
  if (!db) return new Response(null, { status: 503 });
  const job = await db.findBridgeCall(id);
  if (!job) return new Response(null, { status: 404 });
  let completion = job.completion;
  if (job.request) {
    const call = normalizeFinishedCall({
      ...payload, attempt_id: `bridge:${id}`, app_id: job.request.sarvamAgentId,
    }, job.request);
    if (!call) return new Response(null, { status: 400 });
    completion = await db.sealBridgeCall(id, { request: job.request, call }) ??
      (await db.findBridgeCall(id))?.completion;
  }
  if (!completion) return new Response(null, { status: 409 });
  await recordFinishedCall(db, completion.call, completion.request.gateDecision);
  return new Response(null, { status: 204 });
}

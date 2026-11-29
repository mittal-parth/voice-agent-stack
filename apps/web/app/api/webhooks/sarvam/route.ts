/** Verify Sarvam deliveries and dispatch handlers for the stored call. */
import { dispatchFinishedCall, normalizeFinishedCall } from "@canopy/core";
import { verifySarvamSignature } from "@canopy/sarvam";
import { repository } from "../../../../lib/canopy";

const callbackToken = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const maxBytes = 1_000_000;

export async function POST(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  if (token !== null && !callbackToken.test(token)) return new Response(null, { status: 401 });
  if (Number(request.headers.get("content-length")) > maxBytes) return new Response(null, { status: 413 });

  const raw = new Uint8Array(await request.arrayBuffer());
  if (raw.length > maxBytes) return new Response(null, { status: 413 });

  if (!token && !verifySarvamSignature(raw, request.headers, process.env.SARVAM_WEBHOOK_SECRET ?? "")) {
    return new Response(null, { status: 401 });
  }

  const db = repository();
  if (!db) return new Response(null, { status: 503 });

  let pending = token ? await db.findOutbound(token) : null;
  if (token && !pending) return new Response(null, { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return new Response(null, { status: 400 });
  }
  const call = normalizeFinishedCall(payload, pending?.attempt);
  if (!call) return new Response(null, { status: 400 });
  if (token && pending && !pending.attemptId) {
    await db.bufferOutboundCallback(token, pending.attempt, call);
    pending = await db.findOutbound(token);
    if (!pending?.attemptId) return new Response(null, { status: 202 });
  }
  if (pending && pending.attemptId !== call.sarvamCallId) return new Response(null, { status: 401 });

  const stored = await db.saveFinishedCall(call, pending?.attempt.gateDecision ?? null);
  if (stored) await dispatchFinishedCall(stored);
  if (token && pending?.attempt.earlyCallback) await db.clearOutboundCallback(token, pending.attempt);
  return new Response(null, { status: 204 });
}

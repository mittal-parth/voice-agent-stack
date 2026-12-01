/** Relay keypad commands and boolean outcomes to the authenticated phone worker. */
import { isToolAuthorized, keypadResultInput } from "@canopy/core";
import { repository } from "../../../../lib/canopy";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store" };

/** Give the worker one command for its current call. */
export async function GET(request: Request) {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_BRIDGE_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const callId = new URL(request.url).searchParams.get("call");
  if (!callId || !uuid.test(callId)) return new Response(null, { status: 400 });
  const db = repository();
  if (!db) return new Response(null, { status: 503 });
  const command = await db.claimBridgeKeypad(callId);
  return command ? Response.json(command, { headers }) : new Response(null, { status: 204, headers });
}

/** Store the result without forwarding caller input. */
export async function PUT(request: Request) {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_BRIDGE_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const callId = searchParams.get("call");
  const id = searchParams.get("id");
  if (!callId || !id || !uuid.test(callId) || !uuid.test(id)) return new Response(null, { status: 400 });
  const result = keypadResultInput.safeParse(await request.json().catch(() => undefined));
  if (!result.success) return new Response(null, { status: 400 });
  const db = repository();
  if (!db) return new Response(null, { status: 503 });
  await db.finishBridgeKeypad(callId, id, result.data.ok);
  return new Response(null, { status: 204, headers });
}

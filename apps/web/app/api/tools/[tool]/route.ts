/** Serve registered in-call tools to authenticated Sarvam requests. */
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { capabilities, dispatchTool, isToolAuthorized, keypadToolInput, keypadToolTimeoutMs } from "@canopy/core";
import { repository } from "../../../../lib/canopy";

export const maxDuration = 30;

export async function POST(request: Request, { params }: RouteContext<"/api/tools/[tool]">) {
  const authorizationSecret = process.env.CANOPY_TOOL_SECRET;
  if (!isToolAuthorized(request.headers.get("authorization"), authorizationSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { tool } = await params;
  const payload = await request.json().catch(() => undefined);
  if (payload === undefined) return Response.json({ error: "Invalid JSON" }, { status: 400 });

  if (capabilities.get("keypad")?.sarvam.tools.includes(tool)) {
    const input = keypadToolInput(tool, payload);
    if (!input) return Response.json({ error: "Invalid tool input" }, { status: 400 });
    const db = repository();
    const job = (await db?.findBridgeCall(input.callId))?.request;
    let ok = false;
    // The SIP leg has ended by this point even if a crashed worker left the job claimed.
    if (db && job?.keypad && Date.now() < Date.parse(job.dialBy) + 240_000 && !request.signal.aborted) {
      const id = randomUUID();
      const deadline = Date.now() + keypadToolTimeoutMs;
      await db.queueBridgeKeypad(input.callId, { ...input.operation, id, deadline: new Date(deadline).toISOString() });
      while (!request.signal.aborted && Date.now() < deadline) {
        const result = await db.getBridgeKeypadResult(input.callId, id);
        if (result !== null) {
          ok = result;
          break;
        }
        await setTimeout(350);
      }
    }
    return Response.json({ ok }, { headers: { "Cache-Control": "no-store" } });
  }

  const { body, status } = await dispatchTool(tool, payload, {
    authorizationSecret,
    attemptId: request.headers.get("Sarvam-Attempt-Id") ?? undefined,
  });
  return Response.json(body ?? null, { status });
}

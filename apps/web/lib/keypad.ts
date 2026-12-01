/** Send keypad requests from the supervisor console or Sarvam to the live worker. */
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { keypadToolInput, keypadToolTimeoutMs, type KeypadOperation } from "@canopy/core";
import { repository } from "./canopy";
import { bridgeToolWindowOpen } from "./outbound";

/** Run one validated keypad operation on a currently claimed, keypad-enabled call. */
export async function runKeypadTool(name: string, payload: unknown, signal: AbortSignal) {
  const input = keypadToolInput(name, payload);
  if (!input) return Response.json({ error: "Invalid tool input" }, { status: 400 });
  const db = repository();
  const job = (await db?.findBridgeCall(input.callId))?.request;
  const ok = db && job?.keypad && bridgeToolWindowOpen(job)
    ? await runBridgeKeypad(db, input.callId, input.operation, signal) : false;
  return Response.json({ ok }, { headers: { "Cache-Control": "no-store" } });
}

export async function runBridgeKeypad(
  db: NonNullable<ReturnType<typeof repository>>, callId: string, operation: KeypadOperation, signal: AbortSignal,
) {
  if (signal.aborted) return false;
  const id = randomUUID();
  const deadline = Date.now() + keypadToolTimeoutMs;
  await db.queueBridgeKeypad(callId, { ...operation, id, deadline: new Date(deadline).toISOString() });
  while (!signal.aborted && Date.now() < deadline) {
    const result = await db.getBridgeKeypadResult(callId, id);
    if (result !== null) return result;
    await setTimeout(350);
  }
  return false;
}

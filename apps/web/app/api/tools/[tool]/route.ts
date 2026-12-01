/** Serve registered in-call tools to authenticated Sarvam requests. */
import { capabilities, dispatchTool, isToolAuthorized } from "@canopy/core";
import { handleBridgeCallbackTool } from "../../../../lib/callbacks";
import { runKeypadTool } from "../../../../lib/keypad";

export const maxDuration = 30;

export async function POST(request: Request, { params }: RouteContext<"/api/tools/[tool]">) {
  const authorizationSecret = process.env.CANOPY_TOOL_SECRET;
  if (!isToolAuthorized(request.headers.get("authorization"), authorizationSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { tool } = await params;
  const payload = await request.json().catch(() => undefined);
  if (payload === undefined) return Response.json({ error: "Invalid JSON" }, { status: 400 });

  if (tool === "resolve_callback" || (tool === "propose_callback" && payload && typeof payload === "object" && "call_id" in payload)) {
    return handleBridgeCallbackTool(tool, payload, authorizationSecret!);
  }

  if (capabilities.get("keypad")?.sarvam.tools.includes(tool)) {
    return runKeypadTool(tool, payload, request.signal);
  }

  const { body, status } = await dispatchTool(tool, payload, {
    authorizationSecret,
    attemptId: request.headers.get("Sarvam-Attempt-Id") ?? undefined,
  });
  return Response.json(body ?? null, { status });
}

/** Serve registered in-call tools to authenticated Sarvam requests. */
import { dispatchTool, isToolAuthorized } from "@canopy/core";

export async function POST(request: Request, { params }: RouteContext<"/api/tools/[tool]">) {
  const authorizationSecret = process.env.CANOPY_TOOL_SECRET;
  if (!isToolAuthorized(request.headers.get("authorization"), authorizationSecret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { tool } = await params;
  const payload = await request.json().catch(() => undefined);
  if (payload === undefined) return Response.json({ error: "Invalid JSON" }, { status: 400 });

  const { body, status } = await dispatchTool(tool, payload, {
    authorizationSecret,
    attemptId: request.headers.get("Sarvam-Attempt-Id") ?? undefined,
  });
  return Response.json(body ?? null, { status });
}

/** Accept authenticated scheduler requests and submit the due callbacks. */
import { isToolAuthorized } from "@canopy/core";
import { dispatchDueCallbacks } from "../../../../lib/callbacks";

export async function POST(request: Request) {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_CALLBACK_CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const result = await dispatchDueCallbacks();
  if (!result) return new Response(null, { status: 503 });
  return Response.json(result);
}

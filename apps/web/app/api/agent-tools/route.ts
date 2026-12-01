/** Expose the same authenticated call tools to every linked voice agent. */
import { isToolAuthorized } from "@canopy/core";
import { serveAgentToolMcp } from "@canopy/sarvam";
import { handleBridgeCallbackTool } from "../../../lib/callbacks";
import { runDocumentTool } from "../../../lib/documents";
import { runKeypadTool } from "../../../lib/keypad";

export const maxDuration = 30;
const callId = { type: "string", format: "uuid", description: "Bind this to the harbor_call_id input from the current bridge call." };
const language = { type: "string", enum: ["en", "hi", "hinglish"], description: "Language spoken by the caller." };

const tools: Parameters<typeof serveAgentToolMcp>[1] = [
  { name: "request_keypad_consent", description: "After the caller agrees to continue, play the private press-1 prompt and wait for a real keypress. Only ok=true confirms consent.",
    inputSchema: { type: "object" as const, properties: { call_id: callId, language: { ...language, enum: ["en", "hi"] } }, required: ["call_id", "language"] } },
  { name: "request_document", description: "After the caller agrees to share a bill, show a one-time upload QR. Ask the caller to scan it and tell you once the photo is uploaded.",
    inputSchema: { type: "object" as const, properties: { call_id: callId }, required: ["call_id"] } },
  { name: "get_document_result", description: "Read Sarvam Document AI results from the uploaded bill. Read back only the returned fields.",
    inputSchema: { type: "object" as const, properties: { call_id: callId }, required: ["call_id"] } },
  { name: "propose_callback", description: "Get a precise callback slot from the caller's original phrase. Read the returned line and wait for a clear answer.",
    inputSchema: { type: "object" as const, properties: { call_id: callId, phrase: { type: "string" }, language }, required: ["call_id", "phrase", "language"] } },
  { name: "resolve_callback", description: "Confirm the latest proposal after an explicit yes. Cancel if the caller declines, changes the time, or opts out.",
    inputSchema: { type: "object" as const, properties: {
      call_id: callId, action: { type: "string", enum: ["confirm", "cancel"] },
      proposal: { type: "string", description: "Opaque ID from the latest offer. Required to confirm." },
      reason: { type: "string", description: "Short reason from the conversation, if known." },
    }, required: ["call_id", "action"] } },
];

export async function POST(request: Request) {
  const secret = process.env.CANOPY_TOOL_SECRET;
  if (!secret || !isToolAuthorized(request.headers.get("authorization"), secret)) {
    return new Response(null, { status: 401 });
  }
  return serveAgentToolMcp(request, tools, async (name, args, signal) => {
    if (name !== "request_document" && name !== "get_document_result" && name !== "request_keypad_consent" &&
        name !== "propose_callback" && name !== "resolve_callback") {
      return { isError: true, content: [{ type: "text", text: "Unknown Harbor tool" }] };
    }
    try {
      const result = name === "request_document" || name === "get_document_result"
        ? await runDocumentTool(args, name === "request_document" ? "request" : "result")
        : name === "request_keypad_consent" ? await runKeypadTool(name, args, signal)
          : await handleBridgeCallbackTool(name, args, secret);
      const data = await result.json();
      return { isError: !result.ok, content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
    } catch {
      return { isError: true, content: [{ type: "text", text: "The Harbor tool is temporarily unavailable." }] };
    }
  });
}

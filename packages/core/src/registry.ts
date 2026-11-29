/** Extension points for capability configuration, in-call tools and finished call processing. */
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Capability, FinishedCallHandler, StoredCall, Tool, ToolContext } from "./types";

export const capabilities = new Map<string, Capability>();
export const finishedCallHandlers = new Map<string, FinishedCallHandler>();

const tools = new Map<string, Tool<unknown>>();

/** Register a tool with its input validator and handler. */
export function registerTool<Input>(name: string, tool: Tool<Input>) {
  if (tools.has(name)) throw new Error(`Tool is already registered: ${name}`);
  tools.set(name, {
    input: tool.input,
    run: (value, context) => tool.run(value as Input, context),
  });
}

/** Authorize a tool request with the configured shared bearer key. */
export function isToolAuthorized(authorization: string | null, secret: string | undefined) {
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const actual = createHash("sha256").update(authorization.slice(7)).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(actual, expected);
}

/** Validate and dispatch the registered tool by name. */
export async function dispatchTool(name: string, value: unknown, context: ToolContext = {}) {
  const tool = tools.get(name);
  if (!tool) return { status: 404, body: { error: "Tool not found" } } as const;

  const input = tool.input.safeParse(value);
  if (!input.success) return { status: 400, body: { error: "Invalid tool input" } } as const;

  return { status: 200, body: await tool.run(input.data, context) } as const;
}

/** Run installed handlers after the call record is durable. */
export async function dispatchFinishedCall(call: StoredCall) {
  for (const handle of finishedCallHandlers.values()) await handle(call);
}

// Track implementations fill in the Sarvam installation details for these capabilities.
for (const id of ["callbacks", "documents", "takeover", "keypad"]) {
  capabilities.set(id, { id, settings: z.object({}), sarvam: { tools: [], variables: [], promptSnippet: "" } });
}

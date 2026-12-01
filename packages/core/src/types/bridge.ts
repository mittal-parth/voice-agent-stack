/** The live room state and transcript shared by the phone worker and supervisor console. */
export type BridgeFloor = "agent" | "connecting_mic" | "supervisor" | "returning" | "ended";

export type BridgeTurn = {
  role: "agent" | "user" | "supervisor" | "handoff" | "keypad";
  text: string;
  at: string;
  speaker?: string;
  language?: string;
  event?: "takeover" | "hand_back_requested" | "hand_back" | "handoff_failed" | "keypad_consent" | "agent_unavailable";
  prompted_at?: string;
  context?: string;
};

export interface LiveBridgeCall {
  id: string;
  agent: string;
  caller: string;
  startedAt: string;
  keypad?: boolean;
  documents?: boolean;
  callbacks?: boolean;
}

export type LiveBridgeToolResult =
  | { ok: boolean }
  | { uploadUrl: string | null; documentId: string }
  | { status: "needs_clarification"; line: string }
  | { status: "proposed"; line: string; slot: string; proposal: string }
  | { status: "confirmed" };

export interface LiveBridgeSnapshot {
  floor: BridgeFloor;
  owner: string | null;
  agentAvailable?: boolean;
  keypadActive?: boolean;
  turns: BridgeTurn[];
}

export type LiveBridgeCommand = "status" | "takeover" | "hand_back";

export type KeypadOperation =
  | { tool: "check_pin" | "request_keypad_consent"; language: "en" | "hi" }
  | { tool: "press_key"; key: string };

export type BridgeKeypadCommand = KeypadOperation & { id: string; deadline: string };

/** The live room state and transcript shared by the phone worker and supervisor console. */
export type BridgeFloor = "agent" | "connecting_mic" | "supervisor" | "returning" | "ended";

export type BridgeTurn = {
  role: "agent" | "user" | "supervisor" | "handoff";
  text: string;
  at: string;
  speaker?: string;
  language?: string;
  event?: "takeover" | "hand_back_requested" | "hand_back" | "handoff_failed";
  context?: string;
};

export interface LiveBridgeCall {
  id: string;
  agent: string;
  caller: string;
  startedAt: string;
}

export interface LiveBridgeSnapshot {
  floor: BridgeFloor;
  owner: string | null;
  turns: BridgeTurn[];
}

export type LiveBridgeCommand = "status" | "takeover" | "hand_back";

/** Shared Canopy domain behavior and extension contracts. */
export { checkContact, getCallingWindow, normalizeFinishedCall, phoneNumber } from "./calls";
export {
  capabilities, dispatchFinishedCall, dispatchTool, finishedCallHandlers, isToolAuthorized, registerTool,
} from "./registry";
export type * from "./types";

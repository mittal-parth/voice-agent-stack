/** Return the current bill extraction state to the voice agent. */
import { handleDocumentTool } from "../../../../lib/documents";

export function POST(request: Request) {
  return handleDocumentTool(request, "result");
}

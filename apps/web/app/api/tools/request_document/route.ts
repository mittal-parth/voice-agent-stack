/** Let an authenticated voice tool request the current caller's upload link. */
import { handleDocumentTool } from "../../../../lib/documents";

export function POST(request: Request) {
  return handleDocumentTool(request, "request");
}

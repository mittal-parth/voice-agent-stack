/** Retry queued and pending extraction jobs over the authenticated scheduler endpoint. */
import { isToolAuthorized } from "@canopy/core";
import { repository } from "../../../../lib/canopy";
import { processDocument } from "../../../../lib/documents";

export const maxDuration = 30;

export async function POST(request: Request) {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_DOCUMENT_CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const db = repository();
  if (!db) return new Response(null, { status: 503 });

  const documents = await db.listDueDocuments(new Date().toISOString());
  await Promise.all(documents.map(processDocument));
  return Response.json({ due: documents.length });
}

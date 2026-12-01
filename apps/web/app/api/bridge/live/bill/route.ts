/** Show agent-created workflow evidence to the signed-in supervisor. */
import { bridgeDocumentCallInput, canUploadDocument } from "@canopy/core";
import QRCode from "qrcode";
import { createAuthClient } from "../../../../../lib/auth";
import { repository } from "../../../../../lib/canopy";
import { documentUploadUrl } from "../../../../../lib/documents";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const auth = await createAuthClient();
  const session = await auth?.auth.getClaims();
  if (session?.error || !session?.data?.claims.sub || session.data.claims.is_anonymous) {
    return new Response(null, { status: 401, headers });
  }
  const input = bridgeDocumentCallInput.safeParse({ call_id: new URL(request.url).searchParams.get("id") });
  if (!input.success) return new Response(null, { status: 400, headers });
  const db = repository();
  if (!db) return new Response(null, { status: 503, headers });
  const id = input.data.call_id;
  const job = await db.findBridgeCall(id);
  const call = job?.request ?? job?.completion?.request;
  if (!call) return new Response(null, { status: 404, headers });
  const offer = call.agentCallback;
  const callback = offer ? { status: offer.confirmed ? "confirmed" : "proposed", slot: offer.slot } : null;
  const bill = call.documents ? await db.findDocument("interaction_id", `bridge:${id}`) : null;
  if (!bill) return Response.json({ status: "not_requested", callback }, { headers });

  const open = canUploadDocument(bill.status, bill.expires_at);
  const url = open ? documentUploadUrl(bill.id) : null;
  return Response.json({
    status: bill.status === "awaiting_upload" && !open ? "expired" : bill.status,
    documentId: bill.id, uploadUrl: url?.href ?? null, qr: url ? await QRCode.toDataURL(url.href, { width: 240 }) : null,
    source: bill.provider_job_id ? "Sarvam Document AI" : null, fields: bill.status === "ready" ? bill.fields : null, callback,
  }, { headers });
}

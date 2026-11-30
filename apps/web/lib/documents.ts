/** Connect the document tools, public upload and background extraction to Canopy. */
import {
  billExtractionSchema, billVariables, canUploadDocument, documentCallInput, documentIdFromToken,
  documentUploadLifetimeMs, documentUploadToken, isToolAuthorized, readBillFields,
} from "@canopy/core";
import type { DocumentProgress } from "@canopy/db";
import { createSarvamDocumentClient } from "@canopy/sarvam";
import { after } from "next/server";
import { repository } from "./canopy";

function documentProvider() {
  const apiKey = process.env.SARVAM_MODEL_API_KEY;
  const testOrigin = process.env.NODE_ENV === "development" && process.env.CANOPY_TEST_DOCUMENT_ORIGIN;
  if (testOrigin && /^http:\/\/127\.0\.0\.1:\d+$/.test(testOrigin)) {
    return createSarvamDocumentClient({ apiKey: "local-document-fixture", baseURL: testOrigin });
  }
  return apiKey ? createSarvamDocumentClient({ apiKey }) : null;
}

/** Read the configured HTTPS origin and server-side upload signing secret. */
function uploadConfig() {
  const base = URL.parse(process.env.CANOPY_PUBLIC_URL ?? "");
  const secret = process.env.CANOPY_DOCUMENT_UPLOAD_SECRET;
  const local = process.env.NODE_ENV === "development" && base?.hostname === "127.0.0.1" && base.protocol === "http:";
  if (!base || !secret || base.username || base.password || (base.protocol !== "https:" && !local)) return null;
  return { base, secret };
}

/** Build a link at the configured caller-facing origin. */
export function documentUploadUrl(id: string) {
  const config = uploadConfig();
  return config ? new URL(`/u/${documentUploadToken(id, config.secret)}`, config.base) : null;
}

/** Read the record behind an authentic caller link without disclosing it to the browser. */
export async function lookupDocumentUpload(token: string) {
  const id = documentIdFromToken(token, process.env.CANOPY_DOCUMENT_UPLOAD_SECRET);
  const db = repository();
  const document = id && db ? await db.findDocument("id", id) : null;
  return document && Date.parse(document.expires_at) > Date.now() ? document : null;
}

/** Validate a Sarvam tool request and dispatch it using the interaction ID from the tool configuration. */
export async function handleDocumentTool(request: Request, tool: "request" | "result") {
  if (!isToolAuthorized(request.headers.get("authorization"), process.env.CANOPY_TOOL_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const input = documentCallInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Missing or invalid interaction ID" }, { status: 400 });

  const db = repository();
  if (!db) return Response.json({ error: "Document storage is unavailable" }, { status: 503 });
  if (tool === "request") {
    if (!uploadConfig() || !documentProvider()) {
      return Response.json({ error: "Document uploads are unavailable" }, { status: 503 });
    }
    const expiry = new Date(Date.now() + documentUploadLifetimeMs).toISOString();
    const document = await db.requestDocument(input.data.interaction_id, expiry);
    if (canUploadDocument(document.status, document.expires_at)) {
      return Response.json({ status: "awaiting_upload", expires_at: document.expires_at });
    }
    return Response.json({ status: document.status === "awaiting_upload" ? "expired" : "already_uploaded" });
  }

  const document = await db.findDocument("interaction_id", input.data.interaction_id);
  if (!document) return Response.json({ status: "not_requested" });
  if (document.status === "ready" && document.fields) {
    return Response.json({ status: "ready", ...billVariables(document.fields) });
  }
  if (document.status === "failed") return Response.json({ status: "failed" });
  if (document.status === "awaiting_upload") {
    return Response.json({ status: canUploadDocument(document.status, document.expires_at) ? "pending" : "expired" });
  }
  after(() => processDocument(document.id));
  return Response.json({ status: "pending" });
}

/** Advance a document's provider job without holding the live voice tool response open. */
export async function processDocument(id: string) {
  const db = repository();
  const provider = documentProvider();
  if (!db || !provider) return;

  const document = await db.claimDocument(id, new Date());
  if (!document?.claim_id) return;
  let progress: DocumentProgress = { status: "processing" };
  try {
    if (!document.uploaded_at || Date.now() - Date.parse(document.uploaded_at) > documentUploadLifetimeMs) {
      progress = { status: "failed" };
    } else if (!document.provider_job_id) {
      const photo = await db.downloadDocumentPhoto(document.id);
      progress = { status: "processing", jobId: await provider.extract(photo, billExtractionSchema, document.id) };
    } else {
      const status = await provider.status(document.provider_job_id);
      if (status === "completed" || status === "partially_completed") {
        const fields = readBillFields(await provider.results(document.provider_job_id));
        progress = Object.keys(fields).length ? { status: "ready", fields } : { status: "failed" };
      } else if (status === "failed" || status === "rejected") {
        progress = { status: "failed" };
      }
    }
  } catch {
    // Leave network failures due for another poll; submission uses the same provider idempotency key.
  }
  await db.saveDocumentProgress(id, document.claim_id, progress);
}

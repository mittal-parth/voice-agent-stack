/** Accept a caller's photo once and return before extraction begins. */
import { canUploadDocument, documentPhotoMaxBytes, documentPhotoType } from "@canopy/core";
import { after } from "next/server";
import { repository } from "../../../../lib/canopy";
import { lookupDocumentUpload, processDocument } from "../../../../lib/documents";

export const maxDuration = 30;

export async function POST(request: Request, { params }: RouteContext<"/u/[token]/upload">) {
  const { token } = await params;
  const document = await lookupDocumentUpload(token);
  const db = repository();
  if (!db || !document) return new Response(null, { status: 404 });

  const uploadPage = `/u/${token}`;
  const headers = { Location: uploadPage, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (!canUploadDocument(document.status, document.expires_at)) return new Response(null, { status: 303, headers });

  // Allow enough space beyond the file limit for the multipart envelope.
  const maxBodySize = documentPhotoMaxBytes + 4_096;
  const tooLarge = Number(request.headers.get("content-length")) > maxBodySize;
  let bodySize = 0;
  const body = tooLarge ? null : request.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bodySize += chunk.byteLength;
      if (bodySize > maxBodySize) controller.error(new Error("The photo is too large"));
      else controller.enqueue(chunk);
    },
  }));
  const form = tooLarge || !body ? null : await new Response(body, {
    headers: { "Content-Type": request.headers.get("content-type") ?? "" },
  }).formData().catch(() => null);
  const photo = form?.get("photo");
  const contentType = photo instanceof File ? await documentPhotoType(photo) : null;
  if (!(photo instanceof File) || !contentType) {
    headers.Location = `${uploadPage}?error=photo`;
    return new Response(null, { status: 303, headers });
  }

  if (!canUploadDocument(document.status, document.expires_at)) return new Response(null, { status: 303, headers });
  try {
    await db.storeDocumentPhoto(document.id, photo.slice(0, photo.size, contentType));
  } catch {
    headers.Location = `${uploadPage}?error=upload`;
    return new Response(null, { status: 303, headers });
  }

  after(() => processDocument(document.id));
  return new Response(null, { status: 303, headers });
}

/** Issue private one-time links and validate the photo formats accepted at upload. */
import { createHmac, timingSafeEqual } from "node:crypto";

export const documentUploadLifetimeMs = 15 * 60 * 1000;
export const documentPhotoMaxBytes = 4 * 1024 * 1024;

const tokenPattern = /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.([\w-]{43})$/;

/** Sign the request ID so the same upload link can be recovered without storing a bearer token. */
export function documentUploadToken(id: string, secret: string) {
  const signature = createHmac("sha256", secret).update(`canopy:document-upload:${id}`).digest("base64url");
  return `${id}.${signature}`;
}

/** Return the request ID only for an authentic upload token. */
export function documentIdFromToken(token: string, secret: string | undefined) {
  const match = tokenPattern.exec(token);
  if (!match || !secret) return null;
  const id = match[1];
  return timingSafeEqual(Buffer.from(token), Buffer.from(documentUploadToken(id, secret))) ? id : null;
}

/** Allow a single upload only while the request is still open. */
export function canUploadDocument(status: string, expiry: string, now = Date.now()) {
  return status === "awaiting_upload" && Date.parse(expiry) > now;
}

/** Identify a small JPEG or PNG by its signature before storing or submitting it. */
export async function documentPhotoType(photo: File) {
  if (photo.size < 3 || photo.size > documentPhotoMaxBytes) return null;
  const bytes = Buffer.from(await photo.slice(0, 8).arrayBuffer());
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "image/jpeg";
  if (bytes.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  return null;
}

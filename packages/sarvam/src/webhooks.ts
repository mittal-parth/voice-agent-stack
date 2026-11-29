/** Authenticate saved Sarvam webhook deliveries against their original request bytes. */
import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_SKEW_SECONDS = 5 * 60;

/** Accept a signed delivery with a timestamp within five minutes of receipt. */
export function verifySarvamSignature(
  body: Uint8Array,
  headers: Headers,
  signingSecret: string,
  nowMs = Date.now(),
): boolean {
  const timestamp = headers.get("Sarvam-Timestamp");
  const signature = headers.get("Sarvam-Signature");
  if (!signingSecret || !timestamp || !/^\d{1,12}$/.test(timestamp) ||
      !signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }
  if (Math.abs(Math.floor(nowMs / 1000) - Number(timestamp)) > MAX_SKEW_SECONDS) return false;

  const expected = createHmac("sha256", signingSecret)
    .update(`${timestamp}.`)
    .update(body)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signature.slice("sha256=".length), "hex"));
}

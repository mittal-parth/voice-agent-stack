/** Keep short-lived PKCE state and stored MCP connections confidential. */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { SarvamOAuthState } from "@canopy/sarvam";

export const oauthCookie = "canopy-sarvam-oauth";

export function oauthKey(): Buffer | null {
  const hex = process.env.CANOPY_MCP_TOKEN_KEY;
  return hex && /^[a-f0-9]{64}$/i.test(hex) ? Buffer.from(hex, "hex") : null;
}

export function sealConnection(value: unknown, key: Buffer, owner: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(owner));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function openConnection<T>(encoded: string, key: Buffer, owner: string): T {
  const blob = Buffer.from(encoded, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(blob.subarray(12, 28));
  const value = Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString();
  return JSON.parse(value) as T;
}

export function connectionExpiry(connection: SarvamOAuthState) {
  const seconds = connection.tokens?.expires_in;
  return seconds ? new Date(Date.now() + seconds * 1000).toISOString() : null;
}

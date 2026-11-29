/** Check the signature contract with a synthetic multilingual webhook. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { verifySarvamSignature } from "../src";

const body = readFileSync(new URL("./fixtures/campaign-completed.json", import.meta.url));
const headers = new Headers({
  "Sarvam-Timestamp": "1767225600",
  "Sarvam-Signature": "sha256=58e0ff9a928b0fbf3ce2a490ceb4c1478a27367c885b2b545c35811451ba9380",
});
const now = Date.UTC(2026, 0, 1);

it("accepts a valid signature over the exact bytes", () => {
  expect(verifySarvamSignature(body, headers, "fixture-secret", now)).toBe(true);
});

it("rejects altered bytes, stale or future deliveries, and missing credentials", () => {
  const reformatted = Buffer.from(JSON.stringify(JSON.parse(body.toString())));
  expect(verifySarvamSignature(reformatted, headers, "fixture-secret", now)).toBe(false);
  expect(verifySarvamSignature(body, headers, "fixture-secret", now + 301_000)).toBe(false);
  expect(verifySarvamSignature(body, headers, "fixture-secret", now - 301_000)).toBe(false);
  expect(verifySarvamSignature(body, new Headers(), "fixture-secret", now)).toBe(false);
  expect(verifySarvamSignature(body, headers, "", now)).toBe(false);
});

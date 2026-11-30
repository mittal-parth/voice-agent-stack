/** Check one-time link expiry, photo validation, and extraction-to-variable mapping. */
import { expect, it } from "vitest";
import {
  billVariables, canUploadDocument, documentIdFromToken, documentPhotoMaxBytes,
  documentPhotoType, documentUploadToken, readBillFields,
} from "../src";

it("authenticates links and accepts awaiting photos only before their expiry", () => {
  const id = "5a2b4351-0c70-4f18-8e0a-38109fbdcd11";
  const token = documentUploadToken(id, "test-secret");
  expect(documentIdFromToken(token, "test-secret")).toBe(id);
  expect(documentIdFromToken(token, "different-secret")).toBeNull();
  expect(documentIdFromToken(token.replace(id, "ea9f1dbd-cc3c-4639-89d1-b091041bfef2"), "test-secret")).toBeNull();
  expect(documentIdFromToken("malformed", "test-secret")).toBeNull();
  expect(documentIdFromToken(token, undefined)).toBeNull();

  const expiresAt = "2026-03-01T09:15:00Z";
  const expiry = Date.parse(expiresAt);
  expect(canUploadDocument("awaiting_upload", expiresAt, expiry - 1)).toBe(true);
  expect(canUploadDocument("awaiting_upload", expiresAt, expiry)).toBe(false);
  expect(canUploadDocument("awaiting_upload", "invalid", expiry)).toBe(false);
  expect(canUploadDocument("queued", expiresAt, expiry - 1)).toBe(false);
});

it("detects actual JPEG and PNG signatures and rejects oversized uploads", async () => {
  expect(await documentPhotoType(new File([new Uint8Array([255, 216, 255, 0])], "bill.txt"))).toBe("image/jpeg");
  expect(await documentPhotoType(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "bill.png"))).toBe("image/png");
  expect(await documentPhotoType(new File(["invalid"], "bill.png", { type: "image/png" }))).toBeNull();
  const largePhoto = new Uint8Array(documentPhotoMaxBytes + 1);
  largePhoto.set([255, 216, 255]);
  expect(await documentPhotoType(new File([largePhoto], "bill.jpg"))).toBeNull();
});

it("keeps supported values and confidence even when some fields or annotations are invalid", () => {
  const fields = readBillFields({
    result: { bill_number: "#002001", amount_due_inr: 0, due_date: "2026-02-30", unrequested: "ignore me" },
    annotations: { bill_number: { confidence: 0.97, sources: [] }, amount_due_inr: { confidence: 123 } },
  });
  expect(fields).toEqual({
    bill_number: { value: "#002001", confidence: 0.97 },
    amount_due_inr: { value: 0, confidence: null },
  });
  expect(billVariables(fields)).toEqual({
    document_bill_number: "#002001",
    document_amount_due_inr: "0",
    document_due_date: null,
  });
  expect(readBillFields({ result: { due_date: "2026-02-28" } })).toEqual({
    due_date: { value: "2026-02-28", confidence: null },
  });
  expect(readBillFields({ result: null })).toEqual({});
});

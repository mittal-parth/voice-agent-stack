/** Define the bill fields shared by Document AI, the viewer and the voice tool. */
import { z } from "zod";
import type { BillField, BillFields, BillVariables } from "../types/documents";

export const billFields = ["bill_number", "amount_due_inr", "due_date"] as const satisfies readonly BillField[];

export const billExtractionSchema = {
  type: "object",
  properties: {
    bill_number: { type: "string", description: "The bill or invoice reference as printed, including leading zeroes." },
    amount_due_inr: { type: "number", description: "The amount currently due in Indian rupees, without commas or a currency symbol. Omit if the currency is not Indian rupees." },
    due_date: { type: "string", description: "The last date by which payment is due, as YYYY-MM-DD." },
  },
} as const;

export const documentCallInput = z.object({ interaction_id: z.string().trim().min(1).max(200) });
export const bridgeDocumentCallInput = z.object({ call_id: z.uuid() });

const resultSchema = z.object({
  result: z.object({
    bill_number: z.string().trim().regex(/^#?[\p{L}\p{N}][\p{L}\p{N} /.-]{0,78}$/u).nullish().catch(null),
    amount_due_inr: z.number().finite().min(0).max(1_000_000_000).nullish().catch(null),
    due_date: z.iso.date().nullish().catch(null),
  }),
  annotations: z.record(z.string(), z.object({
    confidence: z.number().min(0).max(1).nullish().catch(null),
  }).catch({})).nullish().catch(null),
});

/** Keep recognized bill fields and their documented confidence scores. */
export function readBillFields(payload: unknown): BillFields {
  const parsed = resultSchema.safeParse(payload);
  if (!parsed.success) return {};
  const { result, annotations } = parsed.data;
  const fields: BillFields = {};
  for (const key of billFields) {
    const value = result[key];
    if (value != null) fields[key] = { value, confidence: annotations?.[key]?.confidence ?? null };
  }
  return fields;
}

/** Map ready bill fields onto the string variables configured in Sarvam. */
export function billVariables(fields: BillFields): BillVariables {
  return {
    document_bill_number: fields.bill_number?.value.toString() ?? null,
    document_amount_due_inr: fields.amount_due_inr?.value.toString() ?? null,
    document_due_date: fields.due_date?.value.toString() ?? null,
  };
}

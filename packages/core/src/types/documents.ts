/** Contracts for a caller's upload and the fields an agent can read back. */
export type DocumentStatus = "awaiting_upload" | "queued" | "processing" | "ready" | "failed";
export type BillField = "bill_number" | "amount_due_inr" | "due_date";
export type BillFields = Partial<Record<BillField, { value: string | number; confidence: number | null }>>;
export type BillVariables = Record<`document_${BillField}`, string | null>;

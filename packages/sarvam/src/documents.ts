/** Submit one photo to Sarvam Document AI and retrieve the asynchronous extraction. */
import type { SarvamDocumentConfig, SarvamDocumentJobStatus } from "./types";

/** Build the authenticated Document AI client independently of the Voice Agents credentials. */
export function createSarvamDocumentClient({ apiKey, baseURL = "https://api.sarvam.ai" }: SarvamDocumentConfig) {
  async function request(path: string, init?: RequestInit): Promise<unknown> {
    const headers = new Headers(init?.headers);
    headers.set("api-subscription-key", apiKey);
    const response = await fetch(new URL(`/doc-ai/v1/job/${path}`, baseURL), {
      ...init, headers, cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`Document AI returned HTTP ${response.status}`);
    return response.json();
  }

  return {
    /** Create the extraction job with a stable idempotency key across submission retries. */
    async extract(photo: Blob, schema: object, idempotencyKey: string) {
      const form = new FormData();
      form.append("file", photo, photo.type === "image/png" ? "bill.png" : "bill.jpg");
      form.append("schema", JSON.stringify(schema));
      form.append("output_format", "json");
      const result = await request("extract", {
        method: "POST", body: form, headers: { "Idempotency-Key": idempotencyKey },
      }) as { job_id?: unknown };
      if (typeof result?.job_id !== "string" || !result.job_id) throw new Error("Document AI did not return a job ID");
      return result.job_id;
    },

    /** Read the provider's current job state before fetching its results. */
    async status(id: string) {
      const result = await request(`${encodeURIComponent(id)}/status`) as { status?: SarvamDocumentJobStatus };
      return result?.status;
    },

    /** Retrieve field values and their extraction annotations. */
    results(id: string) {
      return request(`${encodeURIComponent(id)}/results`);
    },
  };
}

# Track C: documents during the call

The caller uploads a photo mid-call; the agent answers from the extracted fields.

**Owns:** `packages/core/src/documents/`, `packages/db/src/schema/documents.ts`, `apps/web/app/(console)/documents/`, `apps/web/app/u/[token]/` (public upload page), `apps/web/app/api/tools/request_document`, `apps/web/app/api/tools/get_document_result`.

## Tasks

1. Capability `documents`: the tools, the variables for extracted fields, and the prompt snippet ("mil gaya, dekh raha hoon").
2. Tool `request_document`: creates a one-time upload token tied to the call; the console shows its QR code and link on the live call.
3. Upload page: mobile-first and public, holding only a token. Saves the photo to Supabase Storage.
4. Extract: a Document AI job with a schema for each document type (start with a loan statement or bill). Poll it in the background.
5. Tool `get_document_result`: returns "pending" or the fields, which are saved into variables. Answers within the 30 s tool limit.
6. Console: document viewer showing the image, the extracted fields with confidence, and the call it belongs to.
7. Measure how long Extract takes on phone photos and write the numbers up.

## Tests

- Unit: token expiry, mapping results to variables.
- Eval: 15+ photos of real-style bills → field accuracy of at least 85%.
- e2e: request → upload → (mocked) Extract → the tool returns the fields → the viewer shows them.
- Manual: on a real call, scan the QR code, upload a bill, and the agent quotes the amount.

**Later:** send the link over WhatsApp or SMS.

## Run the bill upload workflow

1. Apply the Documents migration through `pnpm db:migrate` or the Supabase SQL Editor. The migration creates the private `call-documents` Storage bucket for JPG and PNG files up to 4 MB.
2. Configure `CANOPY_PUBLIC_URL` with the application's HTTPS origin and `SARVAM_MODEL_API_KEY` with a server-side Document AI key. Set independent random values for `CANOPY_DOCUMENT_UPLOAD_SECRET` and `CANOPY_DOCUMENT_CRON_SECRET`.
3. Create two Sarvam Voice Agents API tools named `request_document` and `get_document_result`. Each sends an authenticated `POST` to its matching path under `/api/tools/` with the `CANOPY_TOOL_SECRET` bearer credential. In the body, set `interaction_id` using the built-in **Interaction ID** from Sarvam's variable picker. Configure that value as call context.
4. Add the three string variables `document_bill_number`, `document_amount_due_inr`, and `document_due_date`. In `get_document_result`, map response fields of the same name to their corresponding variables. Enable the tools on the agent draft, add the Documents capability's prompt instructions to the draft, and commit it through Sarvam.
5. Schedule an authenticated `POST /api/cron/documents` from Supabase Cron or another server-side scheduler. Send `Authorization: Bearer <CANOPY_DOCUMENT_CRON_SECRET>` on each run. A ten-second interval allows progress while the call is live. An upload triggers the first job submission, and in-call result requests also trigger background polling.

When the agent requests a bill, select the pending interaction on **Documents** to open or share its QR and link. The caller can upload one image for 15 minutes. The status changes as the extraction runs. Once the call ends, the viewer links back to its existing call record by Sarvam Interaction ID.

The app accepts images up to 4 MiB. The multipart request fits the standard 4.5 MB Vercel function payload limit, and the upload uses an App Router route handler. The signed upload page prevents caching and referrer sharing. The image is served through the supervisor session.

- [Sarvam Voice Agents API tools and call-context variables](https://docs.sarvam.ai/voice-agents/build/tools/https-tool)
- [Sarvam Document AI Extract](https://docs.sarvam.ai/api-reference/doc-ai/job/extract)
- [Vercel function payload limits](https://vercel.com/docs/functions/limitations)

## Verification

Run `pnpm test:e2e` against a disposable Supabase stack with Storage enabled. The Documents browser test uses a synthetic bill and a loopback Document AI mock. It covers the maximum-size upload, a repeated submission, private photo access, background processing, and the extracted fields in the viewer.

Run the provider accuracy and latency check on 15 or more synthetic or approved bill photos with verified labels for bill number, INR amount due, and due date. Count missing and mismatched fields against the 85% target. Measure elapsed time from job submission through completed field retrieval and report the median and 95th percentile. Include a signed-in supervisor, caller upload, and amount spoken back in the live call check.

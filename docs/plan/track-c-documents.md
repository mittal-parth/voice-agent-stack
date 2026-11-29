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

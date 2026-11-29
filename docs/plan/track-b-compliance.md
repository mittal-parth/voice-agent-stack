# Track B: compliance

Check every contact before dialling, audit every call afterwards, and keep evidence.

**Owns:** `packages/core/src/compliance/`, `packages/db/src/schema/compliance.ts`, `apps/web/app/(console)/compliance/`, `apps/web/app/(console)/dial-lists/`.
**Exposes:** the real `checkContact()` and `getCallingWindow()`, replacing the stubs.

## Tasks

1. Research the rules: TRAI and RBI calling windows, required disclosures, fair-practice language. Cite primary sources in `docs/compliance-rules.md`.
2. Compliance policy: sector rules, calling window in the contact's time zone, our suppression list, frequency caps, caller-ID series check against config. Mock national registry.
3. `checkContact()`: allow or block, with a reason; every decision is saved.
4. Dial list: upload a CSV → the gate checks each contact → allowed contacts are streamed into a Sarvam campaign cohort; blocked contacts are listed with reasons.
5. Capability `disclosure`: the prompt snippet for the AI and recording disclosures. Install it on every agent.
6. Post-call auditor (webhook handler): disclosure spoken, opt-out asked for and honoured (add to the suppression list), abusive or threatening language, outcome contradicting the transcript.
7. Evidence record: gate decision, transcript, audit findings, takeover segments → export as JSON or PDF.
8. Console: compliance inbox of flagged calls, policy settings, dial lists.

## Tests

- Unit: every gate rule, time-zone edge cases, frequency caps.
- Eval: 30+ transcripts with labels for each auditor check, at least 90% agreement.
- e2e: upload a CSV → a DND contact and an out-of-window contact are blocked with reasons → the cohort stream is called (mocked).
- Manual: a real call where the caller says "mujhe call mat karna"; the number lands on the suppression list.

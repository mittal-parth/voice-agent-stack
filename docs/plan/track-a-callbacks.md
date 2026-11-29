# Track A: callbacks

The caller names a time in their own words, the agent confirms a slot, and the system calls back with context.

**Owns:** `packages/core/src/callbacks/`, `packages/db/src/schema/callbacks.ts`, `apps/web/app/(console)/callbacks/`, `apps/web/app/api/tools/propose_callback`, `apps/web/app/api/cron/callbacks`.
**Uses:** `checkContact()` and `getCallingWindow()` from Track B (stubs until B merges).

## Tasks

1. Capability `callbacks`: the output variables (`callback_requested`, `callback_phrase`, `callback_reason`, `language`), the tool definition and the prompt snippet.
2. Resolve a phrase: the LLM reads the phrase and the current time and returns a slot or a range. Plain code then fits it to the calling window, holidays and the suppression list, and returns the nearest allowed slot with the reason.
3. Tool `propose_callback`: returns the slot plus a confirmation line in the caller's language.
4. Webhook handler: save the confirmed callback from the final variables, with the original phrase.
5. Scheduler: `pg_cron` calls `/api/cron/callbacks` every minute. Each due callback passes `checkContact()`, then goes out as Instant Outbound with the summary, the language and an opening line that refers back to the request.
6. Retries: up to 2 within the calling window, then mark it missed. A reschedule during the callback replaces the old one.
7. Holidays: a static list of Indian national holidays and major festivals for 2026–27.
8. Console: callback queue showing phrase → slot, status, reschedule, cancel.

## Tests

- Unit: fitting a slot to windows, holidays, Sundays, time zones and ranges; retry rules.
- Eval: 40+ phrases in Hindi, English and Hinglish → slot, at least 90% exact.
- e2e: a fixture webhook → the callback appears in the queue → the cron fires → Instant Outbound is called (mocked).
- Manual: say "parso shaam 6 ke baad" on a real call; the callback arrives and the agent refers back to it.

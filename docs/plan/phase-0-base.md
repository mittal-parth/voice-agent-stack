# Phase 0: shared base

Done serially by one agent. Every track starts from this. Spike S runs alongside it ([spike-bridge.md](spike-bridge.md)).

## Tasks

1. **Repo.** `git`, pnpm workspaces, Turborepo, strict TypeScript, lint, GitHub Actions running typecheck, lint, unit, e2e and evals.
2. **Database.** Supabase CLI running locally in Docker; Drizzle in `packages/db`. Core tables: `agents`, `contacts`, `calls` (never edited after it is written), `call_events`, `oauth_tokens`, `settings`.
3. **Auth.** Supabase Auth with Google. An email and password form appears only in dev, using `BINDU_DEV_EMAIL` and `BINDU_DEV_PASS`. Middleware closes every console route until someone signs in.
4. **Sarvam REST client** (`packages/sarvam`). Instant Outbound, campaigns and cohort streaming, analytics. Checks the webhook signature. MSW mocks plus recorded webhook fixtures.
5. **LLM client.** Sarvam chat completions, with the model chosen per task in config (105B or a token-factory model).
6. **Registries** (`packages/core/src/registry.ts`):
   - **Capability**: id, settings schema, and what to install in Sarvam (tools, variables, prompt snippet).
   - **Tool**: name → handler. Served at `/api/tools/[tool]` with a shared bearer secret.
   - **Webhook handler**: runs on each finished call, after `/api/webhooks/sarvam` has written the Call record.
7. **Interface stubs.** `checkContact()` always allows, `getCallingWindow()` returns 9am–7pm. Tracks replace these with the real versions.
8. **Eval runner** (`packages/evals`). A JSONL golden-set format, an LLM judge, and a threshold per eval enforced in CI.
9. **UI step** (with you; then Track U carries it on):
   - Start from the [Track U design handoff and screen mocks](track-u-ui.md#design-handoff) when building the shell, sign-in screen and component kit.
   - Theme tokens and the console shell (sidebar with one nav slot per feature).
   - The kit: data table, status pill, live call card, transcript, timeline, evidence panel, empty states.
   - A gallery page, with Playwright screenshot tests.
10. **MCP connect spike.** "Connect Sarvam" with OAuth (dynamic client registration and PKCE); store and refresh tokens; list agents. If that fails, write it up and fall back to copy-paste setup steps.
11. **Agents.** Link an existing Sarvam agent or create one from a template; switch capabilities on and off; install through MCP; show a checklist of what is installed.
12. **Call now.** Pick an agent and a number → `checkContact()` → Instant Outbound → the Call record appears when the webhook arrives.

## Tests

- Unit: webhook signature, Call record writing, registry dispatch, tool authentication.
- e2e: sign in → link an agent → Call now (Sarvam mocked) → the call appears.
- Manual: a real Call now on your phone through Sarvam's native Vobiz connection; the webhook arrives and the Call record is complete.

## Done when

All tracks can start without touching the shared files, apart from adding one line to the registry or the nav.

# Canopy

A supervisor console for Sarvam Voice Agents. See the [build plan](docs/plan/00-overview.md).

## Local development

1. Use Node.js 24 and the pnpm version in `package.json`. Run `pnpm install`.
2. Start Docker and run `pnpm db:start`. Run `pnpm exec supabase status` locally to find the API URL, publishable key, and database URL.
3. Put `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the root `.env` or in `apps/web/.env.local`. For the local Docker database, export its `DATABASE_URL` and run `pnpm db:migrate`. Run `pnpm dev` to open the console on port 3000.
4. Create a confirmed email user in Supabase Auth for development sign-in. Use its email and password in the form. For a hosted deployment, enable the Google provider, allow the deployment's `/auth/callback` URL in Supabase, and disable public sign-ups for the supervisor console.

Use `pnpm db:generate` after editing the Drizzle schema.

## Hosted database setup

For a fresh hosted Supabase project, run [the base migration](packages/db/drizzle/0000_base.sql) followed by [the call protection migration](packages/db/drizzle/0001_append_only_calls.sql) in the dashboard's SQL Editor. Record which files you apply. SQL Editor runs do not update Drizzle's migration journal, so continue applying new files in order in the dashboard.

Canopy reads and writes its tables through the Supabase Data API. Enable it on the hosted project with automatic table grants off, then run [the server access migration](packages/db/drizzle/0002_server_data_access.sql) in the SQL Editor. Set `SUPABASE_SECRET_KEY` on the server only. Set `CANOPY_PUBLIC_URL` to the HTTPS origin Sarvam can call. The Call now flow reserves a private callback URL, then binds it to the attempt returned by Sarvam.

For Sarvam MCP, set `CANOPY_MCP_TOKEN_KEY` to a 32-byte random hex key. From Agents, use **Connect Sarvam** to register the OAuth client and list agents. If authorization fails, use the manual linking form. `SARVAM_WEBHOOK_SECRET` is the signing secret for saved campaign webhooks. `CANOPY_TOOL_SECRET` authenticates tool requests.

## Checks

Run `pnpm lint`, `pnpm typecheck`, and `pnpm test`. For `pnpm test:e2e`, install Chromium with `pnpm --filter @canopy/web exec playwright install chromium` and export the two browser settings plus `BINDU_DEV_EMAIL` and `BINDU_DEV_PASS`. Against loopback Supabase, supplying `SUPABASE_SERVICE_ROLE_KEY` instead of the dev account lets the test create and clean up its own user.

The eval runner uses the Sarvam judge when `SARVAM_MODEL_API_KEY` is available. Otherwise CI checks the golden files and threshold offline.

## Callback milestone

Apply [the callbacks migration](packages/db/drizzle/0003_callbacks.sql) after the base migrations. For an agent draft, configure a `propose_callback` HTTP tool that POSTs to `/api/tools/propose_callback` with the `CANOPY_TOOL_SECRET` bearer token. The request has two fields, `phrase` and `language` (`en`, `hi`, or `hinglish`). The milestone supports today, tomorrow and the day after tomorrow paired with morning, afternoon or evening in English, Hindi and Hinglish. Times use IST.

Ask the returned `line` and wait for the caller's approval. When the tool returns `proposed` and the caller agrees, set `callback_requested` to true. Return the original `callback_phrase`, the exact `callback_slot` from `slot`, `callback_proposal` from `proposal`, the `callback_reason`, and `language` as final agent variables. A `needs_clarification` response asks the caller to specify a day and day part. The follow-up request supplies the original phrase, reason and language as agent variables. Configure the agent prompt to resume from that reason.

Use an authenticated `POST /api/cron/callbacks` with `Authorization: Bearer <CANOPY_CALLBACK_CRON_SECRET>` to dispatch due rows. Automated scheduling is configured separately. This milestone submits each claimed row once, with uncertain submissions marked **Needs review**. The local browser check uses the loopback Sarvam mock and advances the queued test slot after verifying the displayed promise.

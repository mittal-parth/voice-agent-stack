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

## Checks

Run `pnpm lint`, `pnpm typecheck`, and `pnpm test`. For `pnpm test:e2e`, install Chromium with `pnpm --filter @canopy/web exec playwright install chromium` and export the two browser settings plus `BINDU_DEV_EMAIL` and `BINDU_DEV_PASS`. Against loopback Supabase, supplying `SUPABASE_SERVICE_ROLE_KEY` instead of the dev account lets the test create and clean up its own user.

<p><img src="apps/web/public/art/wave.png" width="64" alt="Harbor logo"></p>

# Harbor

Harbor is a supervisor console for teams that run Sarvam voice agents. Start calls, step in when a caller needs a person, and see what happened afterward.

## Why we built it

- **Live takeover and hand-back.** Sarvam can transfer a call to a person. Harbor lets a supervisor listen in, take over, and hand the same call back to the AI with a recap. ([Retell AI](https://docs.retellai.com/features/live-monitoring) offers live listening and one-way takeover.)
- **Callbacks requested by callers.** Scheduling a callback based on what a caller says takes a custom workflow in Sarvam. In Harbor, a request like “parso shaam” becomes a confirmed time, and the agent remembers why it’s calling back. ([Bland AI](https://university.bland.ai/modules/3/lesson-1) can schedule a callback through a webhook.)
- **Call compliance.** Harbor checks opt-outs and recent attempts before dialing, flags transcript issues after the call, and keeps the evidence with the call record. Teams using Sarvam would have to put those checks together themselves. ([Retell AI](https://docs.retellai.com/features/post-call-analysis) offers post-call analysis.)
- **Keypad input.** Phone keypad input is still on Sarvam’s roadmap. Harbor already uses it to collect consent and verify PINs, sharing only pass or fail with the AI when someone enters a PIN. ([ElevenLabs](https://elevenlabs.io/docs/eleven-agents/customization/multimodal-input) accepts keypad digits as input.)
- **Bill uploads during calls.** Sarvam can read bills through its separate Document AI API. Harbor brings that into the call with a one-time upload link so the agent can use the bill details while the caller is still on the line. ([VocaLoop](https://vocaloop.ai/documentation) offers mid-call photo uploads as an add-on.)

## Features

- **Manage agents.** Connect a Sarvam workspace or link an agent by hand. Keep the agent’s voice and conversation in Sarvam.
- **Place outbound calls.** Use **Call now** to reach one person, or import a CSV in **Dial lists** to see which contacts pass the pre-dial checks.
- **Supervise live calls.** Listen without joining the conversation, take over if needed, and hand the call back to the agent with a recap. These controls apply to calls routed through the bridge.
- **Use the phone keypad.** On bridged calls, verify a PIN without putting the digits in the transcript, ask the caller to press a key to agree, or send a tone to navigate an automated menu.
- **Keep callback promises.** Turn requests in English, Hindi, or Hinglish into an IST slot. Keep the caller’s original words and reason so the agent can pick up where it left off.
- **Review compliance.** Check calling hours, opt-outs, and recent attempts before dialing. After the call, review flagged transcript passages and export the evidence.
- **Read documents during a call.** Share a one-time link or QR code so the caller can upload a bill. Sarvam Document AI reads fields like the amount due and due date for the agent and supervisor.
- **Review finished calls.** See outcomes and transcripts alongside an overview of linked agents and recent calls.

## Screenshots

**Overview** — Start an outbound call and review recent calls and transcripts.

![Harbor overview with call counts, the Call now form, and a finished call transcript](docs/assets/overview.png)

| Callbacks | Compliance |
| :---: | :---: |
| [![Callback queue with the caller’s original words and scheduled time](docs/assets/callbacks.png)](docs/assets/callbacks.png) | [![Compliance inbox with call findings and evidence details](docs/assets/compliance.png)](docs/assets/compliance.png) |

## Data flow

![Harbor data flow showing the Vercel console and API, Amazon Lightsail bridge and timers, Supabase, Sarvam, LiveKit, and Vobiz](docs/assets/data-flow.svg)

[Editable Excalidraw diagram](docs/assets/data-flow.excalidraw) · [Call sequence and interview guide](docs/call-sequence.md)

The Harbor API on Vercel checks whether a call can go ahead before it queues it for the bridge or asks Sarvam to dial directly. The Python worker on Amazon Lightsail claims bridged calls and connects the Sarvam agent to a LiveKit room. Vobiz connects the caller’s phone to that room, and the supervisor joins it from the browser. Lightsail also runs the timers that ask Harbor to check bill processing and due callbacks. Harbor saves call records and compliance evidence in Supabase.

## Stack

- **Console and API** — Next.js, React, TypeScript, and Tailwind CSS
- **Sign-in, records, and uploads** — Supabase Auth, Postgres, and Storage; Drizzle for database migrations
- **Voice agents and document extraction** — Sarvam Voice Agents, Sarvam MCP, and Sarvam Document AI
- **Phone and live audio** — Vobiz SIP, LiveKit, and a Python bridge worker
- **Hosting and scheduled jobs** — Vercel for the web app and APIs, Amazon Lightsail for the worker and systemd timers
- **Monorepo and checks** — pnpm, Turborepo, Vitest, and Playwright

## Run locally

1. Install **Node.js 24**, **pnpm 11.25.0**, and a Docker-compatible container runtime. Start Docker, then run from the repo root:

   ```sh
   pnpm install --frozen-lockfile
   cp .env.example .env
   pnpm db:start
   pnpm exec supabase status
   ```

2. Copy the local values from Supabase into the root `.env`:

   | Variable | Supabase value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Project/API URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key |
   | `SUPABASE_SECRET_KEY` | Secret key |
   | `DATABASE_URL` | Postgres connection URL |

   Keep the secret key and database URL on the server. Apply the migrations and start the app:

   ```sh
   set -a
   . ./.env
   set +a
   pnpm db:migrate
   pnpm dev
   ```

3. Open the local Supabase Studio URL from `supabase status`. In **Authentication → Users**, create an email/password user and mark the email as confirmed.
4. Open [localhost:3000](http://localhost:3000) and sign in with that user using the development email form. Open **Agents** to link your first Sarvam agent.

### Connect voice services

- **Outbound calls.** Set `SARVAM_API_KEY`, `SARVAM_ORG_ID`, and `SARVAM_WORKSPACE_ID` in `.env`. Set `CANOPY_PUBLIC_URL` to an HTTPS origin Sarvam can reach. In **Agents**, use **Connect Sarvam** with `CANOPY_MCP_TOKEN_KEY` set to a random 32-byte hex key, or link an agent manually with its ID, committed version, outbound connection ID, and caller ID.
- **Live supervision.** Configure the web app and Python worker to use the same LiveKit project and `CANOPY_BRIDGE_SECRET`. Set `CANOPY_BRIDGE_CALLER_ID` in the web app and configure the Vobiz trunk on the worker. See the [bridge setup](docs/plan/track-d-bridge.md#d1-monitor-take-over-hand-back) and [worker environment template](spikes/bridge/.env.example).
- **Callbacks and documents.** Configure the agent’s HTTP tools with `CANOPY_TOOL_SECRET` and schedule the authenticated callback and document jobs. For callbacks, the [agent instructions](packages/core/src/registry.ts) define what to send to `propose_callback`. Schedule `POST /api/cron/callbacks` with `CANOPY_CALLBACK_CRON_SECRET` as its bearer token. For bill uploads, follow the [document setup](docs/plan/track-c-documents.md#run-the-bill-upload-workflow). The full list of settings is in [`.env.example`](.env.example).

## Hosted Supabase

For a hosted deployment, apply the [SQL migrations](packages/db/drizzle) in filename order, enable the Supabase Data API with automatic table grants off, and keep `SUPABASE_SECRET_KEY` on the server. If you apply migrations through the SQL Editor, keep track of them separately; the editor does not update Drizzle’s migration journal. Enable Google sign-in, allow the app’s `/auth/callback` URL in Supabase, and turn off public sign-ups.

## Checks

- `pnpm lint`, `pnpm typecheck`, and `pnpm test` run the code checks and unit tests.
- Install Chromium with `pnpm --filter @canopy/web exec playwright install chromium`. For browser tests, export the Supabase settings and either the development credentials (`BINDU_DEV_EMAIL` and `BINDU_DEV_PASS`) or a local `SUPABASE_SERVICE_ROLE_KEY` so the tests can create their own users. Run `pnpm test:e2e` against a disposable local Supabase project to exercise the call and document flows.
- `pnpm evals` checks the golden datasets and uses the Sarvam judge when `SARVAM_MODEL_API_KEY` is set.

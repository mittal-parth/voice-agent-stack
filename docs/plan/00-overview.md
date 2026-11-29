# Plan overview

An ops console that wraps Sarvam Voice Agents: call control, scheduling, compliance and a supervisor console. Sarvam stays the agent runtime. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Decisions: [docs/adr](../adr).

## Features

| # | Feature | One-liner | Who else has it |
|---|---|---|---|
| 1 | Callbacks | "parso shaam" becomes a slot; the agent calls back and remembers why | Nobody (Bolna and Sarvam only schedule batches) |
| 2 | Compliance | Pre-dial gate, post-call auditor, evidence record per call | Retell (US rules only); nobody for India |
| 3 | Documents | The caller uploads a photo mid-call; the agent answers from the extracted fields | Nobody |
| 4 | Takeover and hand-back | A supervisor listens, takes over, then hands back with context | Retell, Exotel, SquadStack (one-way only) |
| 5 | Keypad input | Secure PIN capture, "press 1" consent, navigating phone menus | ElevenLabs, Vapi, Retell |
| 6 | Supervisor console | Live calls, callback queue, compliance inbox, handoff log, per-language metrics | Vapi, Retell (live view only) |
| 7 | Agent setup | Create an agent and switch capabilities on; pushed to Sarvam | Sarvam (no add-ons) |

Later: upload link over WhatsApp or SMS, inbound calls, simulated callers by dialect, CRM write-back.

## System

```
caller phone ⇄ Vobiz ⇄ LiveKit Cloud room (India SIP) ⇄ Sarvam custom SIP trunk
                            ⇡ softphone / supervisor (WebRTC)
                            ⇡ apps/bridge (Python, AWS Mumbai): Saaras transcript, mute, DTMF
apps/web (Next.js, Vercel): console + thin API routes → packages/*
Supabase: Postgres, Auth, pg_cron → /api/cron/*
Sarvam: REST (outbound, campaigns, analytics), MCP (agent setup), models (105B, Saaras, Bulbul, Doc AI)
```

## Repo layout

| Path | Owner | Contents |
|---|---|---|
| `apps/web/app/(console)/<feature>/` | each track | Console pages |
| `apps/web/app/api/` | Phase 0; tracks add folders | Thin routes: webhooks, tools, cron, bridge events |
| `apps/bridge/` | Track D | Python LiveKit worker |
| `packages/core/src/<feature>/` | each track | Domain logic, tested without HTTP |
| `packages/core/src/types/` | shared | All types, one file per feature |
| `packages/core/src/registry.ts` | Phase 0 | Capability, tool and webhook-handler registry |
| `packages/sarvam/` | Phase 0 | REST and MCP clients, webhook check, mocks |
| `packages/db/` | Phase 0; tracks add `schema/<feature>.ts` | Drizzle schema and migrations |
| `packages/ui/` | Track U | Theme and component kit |
| `packages/evals/` | Phase 0; tracks add datasets | Eval runner and golden sets |

## Flow of work

```
Phase 0 (serial: base + UI step + MCP spike) ─┬─ Track A Callbacks ──┐
Spike S (bridge smoke test, in parallel) ─────┼─ Track B Compliance ─┤
                                              ├─ Track C Documents ──┼─ Phase 2 (integration, metrics, Kannada, demo)
                                              ├─ Track D Bridge ─────┤  (D waits on Spike S)
                                              └─ Track U UI ─────────┘
```

## Rules for every track

- Own only your folders; touch shared files only to add one line to a registry or the nav.
- Add tables in `packages/db/src/schema/<feature>.ts`. Generate the migration after rebasing on `main`, just before merging.
- Use another track's work only through its interface in `packages/core/src/types/`. Phase 0 ships a stub for each interface.
- Build pages only from `packages/ui`. Ask Track U for any missing component.
- One worktree and branch per track. Open a PR to `main` and run a code review before it's merged.

## Definition of done (every phase)

- Typecheck and lint pass.
- Unit tests for every function in `packages/core` the track adds.
- Playwright e2e for every page, signed in with the dev login.
- Evals pass their threshold for every LLM step.
- The track's manual call checklist has been run on a real call or with the softphone.

## Your setup

| When | What |
|---|---|
| Phase 0 | Supabase URL and keys plus the dev user; a Vercel project linked to the repo |
| Spike S | A LiveKit Cloud project and keys; Vobiz SIP trunk credentials |
| Track D | AWS access in ap-south-1 |
| Optional | Sarvam inbound SIP review and Vobiz inbound KYC |

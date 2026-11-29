# Track D: bridge (takeover, hand-back, keypad input)

Live monitoring and takeover on any call, hand-back with full context, and secure keypad input. Starts after Spike S passes.

**Owns:** `apps/bridge/`, `packages/core/src/bridge/`, `packages/db/src/schema/bridge.ts`, `apps/web/app/(console)/live/`, `apps/web/app/(console)/softphone/`, `apps/web/app/api/bridge/`.
**Contract:** the bridge's events and commands are defined in `packages/core/src/types/bridge.ts` and exported as a JSON Schema; the Python types are generated from it.

## D1: monitor, take over, hand back

1. Promote the spike's LiveKit setup to real config: trunks, dispatch rules, a Sarvam custom SIP connection used by every agent.
2. Bridge worker (Python, `livekit-agents`, AWS ap-south-1): joins each room and transcribes each participant with Saaras streaming. Posts events (started, turn, takeover, hand-back, ended) to `/api/bridge/events`.
3. Live wall: active rooms from the LiveKit API (polled every 2 s), with Listen, Take over and Hand back.
4. Take over: mute the Sarvam participant's track on the server and publish the supervisor's microphone from the browser.
5. Hand back: summarise the whole conversation, including the human part; hang up the Sarvam leg; place an Instant Outbound with the summary. The bridge sees the room is waiting for hand-back and joins the new Sarvam leg to it instead of dialling Vobiz.
6. Softphone page: join a room as the caller, for development and e2e.
7. Handoff log and score: was context passed, how long the caller waited, did they repeat themselves, why it was handed over.

## D2: keypad input

8. Capability `keypad`: the `check_pin` and `press_key` tools and the prompt snippet.
9. Secure capture: `check_pin` pauses the agent, plays a Bulbul prompt and collects `sip_dtmf_received` digits; the backend checks them and returns only pass or fail. No digits reach a transcript, log or the LLM.
10. Menu navigation: `press_key` sends tones with `publish_dtmf`.
11. Consent: "press 1 to agree" saved as evidence for Track B.

## Tests

- Unit (pytest): room state machine, catching the hand-back call, digit buffer and timeout.
- Unit (Vitest): summary prompt, handoff scoring.
- Eval: hand-back summaries keep every key fact (at least 90%).
- e2e: two browser softphones (caller and supervisor) against a real LiveKit room with Sarvam → take over → hand back → the agent resumes with context.
- Manual (real phone): takeover with hand-back; a keypad PIN shows "verified" and no digits appear anywhere.

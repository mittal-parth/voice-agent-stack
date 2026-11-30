# Spike S: bridge smoke test

Runs alongside Phase 0. Throwaway code under `spikes/bridge/`. Track D starts only if this passes.

## Circuit SDK path

[Circuit's phone bridge](https://github.com/mittal-parth/circuit/blob/9d2670aa3b50e2587a22daa97134d0df0d6dc338/phone_bridge.py) joins a LiveKit room, reads the phone participant's audio, and publishes the agent's reply. [Circuit's Sarvam session](https://github.com/mittal-parth/circuit/blob/9d2670aa3b50e2587a22daa97134d0df0d6dc338/circuit.py#L731-L785) sends that audio to a committed Sarvam agent using the headless Voice Agents SDK. The carrier handles the phone connection. The worker uses the Sarvam app ID and credentials to open the audio session.

Use the outbound flow already tested with Circuit. LiveKit uses the stored trunk identified by `SIP_OUTBOUND_TRUNK_ID` to dial `CIRCUIT_TEST_PHONE` and adds that phone to the worker's room. The trunk must belong to the project identified by `LIVEKIT_URL` and have a default outbound number configured. The stored trunk supplies the Vobiz host, credentials, and outbound number. Use `spikes/bridge/.env.example` for the test settings.

Keep one headless Sarvam voice session open for the call. Forward the caller's audio continuously as 16 kHz mono PCM and publish Sarvam's returned audio as it arrives. Sarvam owns speech recognition, turn-taking, interruption detection, and speech generation. On Sarvam's interruption event, clear any queued playback from the interrupted reply. Circuit's separate transcription and group turn-routing logic is specific to its meeting assistant.

On one outbound call, verify two-way audio, a brief pause mid-sentence, and an interruption while the agent speaks. Measure the time from the end of the caller's utterance to audible reply and the time from interruption to playback stopping. Track the worker's input and playback queue delays separately. Confirm how the SDK interaction and LiveKit call outcome map to Canopy's call records and callbacks before changing the production call path.

Install `spikes/bridge/requirements.txt` in a Python virtual environment. From the repo root, run `python spikes/bridge/outbound.py --dial` to place one call. The script reads the root `.env` and optional `spikes/bridge/.env`. It reports worker-side timings and audio frame counts without saving audio or transcripts. Check audible latency from the handset separately.

### Route Canopy Call now through the worker

Hosted rollout is a separate deployment task. Canopy on Vercel queues the job and records the result. The Python worker stays running on its own host, polls for approved jobs, and keeps the LiveKit and Sarvam audio connections open for the duration of each call. The worker was run locally for the smoke test.

Validate the worker and Canopy together in a test environment. When ready for production, set both `CANOPY_BRIDGE_SECRET` and `CANOPY_BRIDGE_CALLER_ID` on the Canopy server and start the worker as part of the same rollout. Use the Vobiz outbound number for the caller ID so the pre-dial gate checks the same number LiveKit sends. Run `python spikes/bridge/outbound.py --worker` with the same secret, Canopy's origin in `CANOPY_PUBLIC_URL`, the stored LiveKit trunk ID and credentials, and the Sarvam workspace credentials. The signed-in supervisor selects the app and version through the existing linked agent. Scheduled callbacks continue to use Sarvam Instant Outbound.

The worker claims jobs once and rejects expired dial requests. Retries of a completion use the same call ID and original payload. An interrupted worker does not automatically redial a claimed job. This slice records the call outcome, SDK interaction ID, transcript, and gate decision. SDK output variables and callback dispatch over the bridge are outside this slice.

## Original SIP design

1. Create a LiveKit Cloud project. Set up an inbound SIP trunk on the India endpoint, plus a dispatch rule that sends each dialled number to its own room.
2. Create a LiveKit outbound trunk to Vobiz (digest auth, G.711 or G.722).
3. Create a Sarvam custom SIP connection that points at LiveKit's inbound trunk.
4. Place an Instant Outbound call through that connection. LiveKit dials your phone through Vobiz and joins both legs in one room.
5. Join the room from a browser as the softphone, in place of the Vobiz leg.

## Questions to answer (write them up in `spike-bridge-results.md`)

- Which codec is used, is audio heard both ways, and how much latency does the round trip add?
- Does media stay in India? Does Vobiz accept the call?
- Can the server mute the Sarvam participant's track and unmute it again?
- Do keypad presses on the phone show up as `sip_dtmf_received`?
- Can LiveKit send key presses back toward Sarvam?
- What does Sarvam's call log show as the number and the length of the call?
- Can a second Instant Outbound to the same number be caught and joined to the existing room (the hand-back workaround)?

## Done when

Every question has an answer. If anything fails, propose a fix or self-hosting LiveKit on AWS Mumbai.

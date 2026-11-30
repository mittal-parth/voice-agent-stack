# Outbound bridge smoke test

On December 1, 2026, LiveKit placed one outbound call through the stored Vobiz trunk. The phone answered and the published Sarvam agent connected through the Voice Agents SDK. The worker relayed 520 caller audio frames to Sarvam and published 518 agent audio frames to LiveKit. It received one Sarvam interruption event and cleared its playback queue in under 1 ms at the worker's measurement resolution.

These observations confirm the outbound SIP connection and audio flow through the worker. Handset playback and audible interruption latency still need caller confirmation. This run did not produce a speech-end-to-reply timing. Codec, media residency, keypad input, supervisor takeover and hand-back, and Canopy call record and callback integration remain unverified.

## Retry with Sarvam agent version 2

The worker loaded version 2 after the agent's voicemail setting was updated. The outbound call was answered and the worker relayed 3,312 caller audio frames, about 66 seconds at 20 ms per frame, and published 3,122 agent audio frames. Sarvam reported seven interruption events. Each cleared the worker's playback queue within the 1 ms measurement resolution. The caller confirmed the conversation and interruptions worked on the handset. Handset timing and voicemail behavior were not measured.

## Live Canopy Call now

The authorized local test used a temporary calling-window exception for the test recipient. The regular caller ID, registry, suppression, and attempt-limit checks stayed active. The connected call saved the Sarvam interaction ID, eight transcript turns, and the pre-dial decision. Replaying the completion left exactly one new call record and one audit. The temporary exception was removed.

The caller heard two distinct voices at the greeting. A follow-up probe found an automatically dispatched LiveKit agent joining an otherwise empty bridge room. The worker now removes automatic dispatch from its own room and waits for any other agent to leave before dialing. A room probe verified that an already-connected agent left and did not rejoin. The live retry connected and stored five transcript turns, exactly one new call record, and one audit after completion replay.

Sarvam reported `AGENT_ENDS` after 33.27 seconds on the retry. The last agent turn was a check that the caller could hear it, consistent with a silence nudge. The trace did not identify a specific end reason. The worker now starts the Sarvam session after the carrier reports answer and the phone audio track is ready. A simulated dial verified that an unanswered call never starts a Sarvam session.

The live pickup retry confirmed that the carrier reported answer before Sarvam connected and before the first agent audio frame was published. The caller confirmed the call worked. It ended after 25.6 seconds, so this run did not verify a call past 33 seconds. Completion replay left one new call record and one audit. The local calling-window exception was removed.

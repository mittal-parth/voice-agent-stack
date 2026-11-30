# Track D: bridge (takeover, hand-back, keypad input)

Live monitoring and takeover on any call, hand-back with full context, and secure keypad input. Starts after Spike S passes.

## D1: monitor, take over, hand back

Call now evaluates and reserves the pre-dial decision before the worker claims a job. The worker keeps one LiveKit room, one Vobiz SIP participant and one Canopy call ID for the entire attempt. It connects the Sarvam Voice Agents SDK after pickup and publishes agent audio into the room.

- **Listen.** The authenticated Live calls wall discovers answered bridge rooms. The web server grants a short-lived, room-scoped listener token. The supervisor hears the caller and agent with their microphone off.
- **Take over.** The browser checks local microphone permission first. The worker mutes the agent track, invalidates buffered SDK audio, and grants microphone publication to one supervisor. The worker confirms the floor once the microphone track arrives. Missing microphones, lost connections and expired supervisor leases trigger automatic return.
- **Hand back.** The supervisor tells the caller they’re handing back before selecting the action. The worker revokes microphone publication, plays a brief hold tone, and transcribes the caller and supervisor separately with Saaras. It summarizes the transcript into a short recap. The pinned SDK exposes `send_text()`, but a synthetic CALL probe yielded no response to it. A PCM probe produced a spoken response referencing the supplied fact. The bridge therefore synthesizes the recap and sends it through `send_audio()`, without playing the recap itself on the phone. If the original SDK session has ended, the worker starts a fresh session inside the same room.
- **Evidence.** The live and immutable final transcript carry the timestamped floor transitions, the human turns, and any recap the SDK accepted. The existing completion endpoint seals the first result and preserves one call record and audit across retries.

Configure the web app and worker with the same LiveKit project and bridge secret. The worker needs `SARVAM_MODEL_API_KEY` for takeover and hand-back. Start the local worker with `python spikes/bridge/outbound.py --worker`. Open **Live calls** after the caller answers. The local worker allows up to three minutes per phone call.

## D2: keypad input

8. Capability `keypad`: the `check_pin` and `press_key` tools and the prompt snippet.
9. Secure capture: `check_pin` pauses the agent, plays a Bulbul prompt and collects `sip_dtmf_received` digits; the backend checks them and returns only pass or fail. No digits reach a transcript, log or the LLM.
10. Menu navigation: `press_key` sends tones with `publish_dtmf`.
11. Consent: "press 1 to agree" saved as evidence for Track B.

## Tests

- `python -m unittest discover -s spikes/bridge -v` covers floor ownership, context capture, missing microphones and supervisor disconnect.
- The opt-in Playwright bridge fixture exercises authenticated Call now, the pre-dial gate, and concurrent completion replay against disposable Supabase.
- The controlled phone check uses the stored LiveKit/Vobiz trunk and a configured test handset. It checks listen, takeover, hand-back, fact retention, and call/audit counts after replay.
- D2 verification covers keypad handling and confirms captured digits never reach the transcript or logs.

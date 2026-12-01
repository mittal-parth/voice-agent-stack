# Track D: bridge (takeover, hand-back, keypad input)

Live monitoring and takeover on any call, hand-back with full context, and secure keypad input. Starts after Spike S passes.

## D1: monitor, take over, hand back

Call now evaluates and reserves the pre-dial decision before the worker claims a job. The worker keeps one LiveKit room, one Vobiz SIP participant and one Canopy call ID for the entire attempt. It connects the Sarvam Voice Agents SDK after pickup and publishes agent audio into the room.

- **Listen.** The authenticated Live calls wall discovers answered bridge rooms. The web server grants a short-lived, room-scoped listener token. The supervisor hears the caller and agent with their microphone off.
- **Take over.** The browser checks local microphone permission first. The worker mutes the agent track, invalidates buffered SDK audio, and grants microphone publication to one supervisor. The worker confirms the floor once the microphone track arrives. Missing microphones, lost connections and expired supervisor leases trigger automatic return.
- **Hand back.** The supervisor tells the caller they’re handing back before selecting the action. The worker revokes microphone publication, plays a brief hold tone, and transcribes the caller and supervisor separately with Saaras. It summarizes the transcript into a short recap. The pinned SDK exposes `send_text()`, but a synthetic CALL probe yielded no response to it. A PCM probe produced a spoken response referencing the supplied fact. The bridge therefore synthesizes the recap and sends it through `send_audio()`, without playing the recap itself on the phone. If the original SDK session has ended, the worker starts a fresh session inside the same room.
- **Evidence.** The live and immutable final transcript carry the timestamped floor transitions, the human turns, and any recap the SDK accepted. The existing completion endpoint seals the first result and preserves one call record and audit across retries.

Configure the web app and worker with the same LiveKit project and bridge secret. The worker needs `SARVAM_MODEL_API_KEY` for takeover and hand-back. Start the local worker with `python spikes/bridge/outbound.py --worker`. Open **Live calls** after the caller answers. The bridge allows up to 20 minutes per phone call.

Enable **Keypad input**, **Documents**, and **Callbacks** for the linked agent on **Agents**. Bind the shared Harbor tools to that agent so it can collect keypad consent, request a bill photo, read the extraction, and confirm a callback with the caller. **Live calls** shows consent in the transcript and displays the upload QR, extraction status, and callback details as the agent uses those tools. The completed call's compliance audit runs before the callback appears in the queue. The authenticated callback scheduler sends due callbacks from bridged calls back through the bridge after rechecking the contact. See the [agent-first handset demo](../agent-first-demo.md) for the call script.

## D2: keypad input

Enable **Keypad input** for the linked agent and install the `keypad` capability into its Sarvam draft. Create the following Sarvam API tools before installation. Each uses an authenticated `POST` to its matching path under `/api/tools/` on the Canopy HTTPS origin, with the `CANOPY_TOOL_SECRET` bearer credential and a 30-second timeout. Bind `call_id` to the `bridge_keypad_call` input variable as a fixed value for every tool. Add boolean inputs `bridge_pin_verified` and `bridge_consent_confirmed` for recovery. The worker supplies all three variables on bridged calls. Add the capability's prompt snippet to the draft and select the committed version in Canopy.

- `check_pin` accepts `call_id` and optional `language` (`en` or `hi`, defaults to English). The worker pauses both directions of Sarvam audio, plays a Bulbul prompt, and checks one four-digit PIN per call. Set the worker-only `CANOPY_PIN_PEPPER` to a random secret of at least 32 bytes and `CANOPY_PIN_DIGESTS` to a JSON map from approved E.164 numbers to lowercase hex HMAC-SHA-256 digests of `<E.164 number>:<four-digit PIN>`. Provision digests without logging or storing plaintext PINs. The tool receives only `{ ok: boolean }`.
- `press_key` accepts `call_id` and one `key` from `0`–`9`, `*`, or `#`. The worker sends the corresponding SIP event through LiveKit and returns `{ ok: boolean }`.
- `request_keypad_consent` accepts `call_id` and the same optional `language`. The Bulbul prompt asks the caller to press 1 to agree to continue the current call. A valid press after the prompt adds one timestamped consent entry to the immutable transcript and Track B evidence export. A different key or no response yields `{ ok: false }`.

The worker needs `SARVAM_MODEL_API_KEY` for both keypad prompts. The caller's microphone remains outside Sarvam and takeover is unavailable while keypad capture owns the floor. The supervisor can still monitor the call. If the Sarvam session closes within 20 seconds after capture and before the caller speaks again, the worker can open one new session on the same phone connection with the verification and consent outcomes.

## Tests

- `python -m unittest discover -s spikes/bridge -v` covers floor ownership, context capture, missing microphones and supervisor disconnect.
- The opt-in Playwright bridge fixture exercises authenticated Call now, the pre-dial gate, and concurrent completion replay against disposable Supabase.
- The controlled phone check uses the stored LiveKit/Vobiz trunk and a configured test handset. It checks listen, takeover, hand-back, fact retention, and call/audit counts after replay.
- The D2 worker tests cover phone identity, PIN checks and cleanup, exclusive keypad capture, outbound signaling, and scoped consent evidence. The opt-in bridge fixture also checks authenticated keypad command delivery, boolean results, and consent export after completion replay.

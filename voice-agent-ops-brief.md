# Voice agent ops layer for Sarvam: build brief

Compiled November 29, 2026 from research in the Sabu workspace. This is the starting brief for a separate repository.

## Goal

Build an operations layer and dashboard that sits alongside Sarvam Voice Agents. It adds the phone-call features that Sarvam lacks and that competitors such as Retell, ElevenLabs, Vapi, Bolna and Exotel already offer, plus India-specific features that nobody offers well. Sarvam stays the agent runtime and keeps its campaigns, analytics and call logs. We add a layer for call control, scheduling and compliance, and a supervisor console.

This is the **enterprise** prototype for the Sarvam assignment. Sabu, the multiplayer group-call assistant, remains the consumer prototype and covers the requirement to use the Conv AI SDK. This prototype uses Sarvam Voice Agents, Saaras, Bulbul, Sarvam 105B and Document AI as core parts.

**Buyer.** Companies and agencies running Sarvam voice agents on Indian phone lines at volume, such as NBFC collections, insurance renewals, lead follow-up and service bookings. They need human backup, reliable callbacks and an evidence trail for regulators.

**Why phone-first.** Sarvam's stack centres on phone numbers: rented and bring-your-own carriers, inbound lines, campaigns, transfer, DND and voicemail detection. Every gap below is a phone problem. Customers reach the agent only by phone. The supervisor console is the only web surface.

## What Sarvam already has

Don't rebuild these:

- **Agent building:**
  - Versioning with rollback; the Genie copilot.
  - Knowledge base with retrieval and reranking.
  - HTTP tools (30 s maximum wait, can save reply fields into variables), MCP tools, mock tools, start and end hooks.
- **Conversation behaviour:**
  - End call, cold transfer, voicemail detection, language switch.
  - Interruption and eagerness controls, ambience, hotwords.
- **Telephony and campaigns:**
  - Bring your own telephony: Exotel, Twilio, Plivo, Tata Smartflo, Pulse, InTalk, Vobiz, or a custom SIP trunk. Numbers can also be rented through Sarvam, on Vobiz.
  - Number groups, inbound hours.
  - Campaigns with CSV or streamed contacts, allowed hours, retries by outcome, pause and resume, and an org-wide DND list with an API.
- **Testing:** test suites with simulated callers judged by an LLM; A/B experiments (beta, outbound only).
- **Monitoring and data:**
  - Analytics tabs; a turn-level Log Analyser.
  - SQL Boards with alerts.
  - Signed webhooks, CSV export, S3 and SFTP export.
  - BYOK encryption, retention settings.

Docs: <https://docs.sarvam.ai/voice-agents/llms.txt>

## Hard constraints from Sarvam's docs

- **No mid-session context.** The SDK and WebSocket sessions accept only audio during a session. There is no text injection, no variable update, no image, no mute. Variables are set at session start through `agent_variables` or the start hook.
- **Tools are synchronous**, with a 30 s maximum.
- **No scheduled calls.** Instant Outbound has no scheduled-time field, and campaign cohorts have no per-contact time.
- **Transfer is one-way.** It is a cold transfer to an E.164 number or SIP URI, which can be bound to a variable. It is self-serve on Vobiz, Plivo, Exotel (with extra applets) and custom SIP using REFER, or bridged transfer on request. Context headers and agent behaviour after a transfer are undocumented. Human handover is enterprise-only.
- **DTMF (keypad input) is planned, not available.**
- **Custom SIP trunk:**
  - Inbound goes to `15.206.201.21:5060`, failover `65.0.228.209`. It needs a 24–48 h review.
  - Outbound works immediately.
  - Authentication by IP allowlist, digest or registration. IP addresses only, no hostnames. Connection settings can't be edited after creation.
  - Codecs and DTMF are not documented.
- **Rented Sarvam numbers** come with no SIP credentials and can't be forwarded anywhere else.

## Features to build

| # | Feature | Native Sarvam | Our approach | Risk | Estimate |
|---|---|---|---|---|---|
| 1 | Callback scheduling that understands the caller's language | No | Tools, hooks, our scheduler, Instant Outbound | Low | 2–3 d |
| 2 | Compliance stack | DND list only | Pre-dial gate and post-call auditor | Low (tech); legal accuracy is the risk | 3–4 d |
| 3 | Documents during the call | Audio only | WhatsApp or SMS upload, Document AI, polling tool | Medium | 3–4 d |
| 4 | Human takeover and hand-back | One-way transfer | LiveKit SIP bridge | Medium–high | 5–7 d |
| 5 | Keypad input (secure capture, IVR navigation) | Planned | The same bridge | Medium | 2–3 d after #4 |
| 6 | Supervisor dashboard | — | Web console over all of the above | Low | ongoing |

### 1. Callback scheduling

**During the call.** The agent fills output variables:

- `callback_requested`
- `callback_phrase`, the caller's exact words, e.g. "parso shaam", "Diwali ke baad", "6 ke baad, Sunday nahi"
- `callback_reason`
- `language`

An HTTP tool, `propose_callback`, uses Sarvam 105B to resolve the phrase into a time slot. It clamps the slot to the sector's calling window and the DND and consent rules. The agent confirms on the call: "Toh Thursday shaam 6:30, theek hai?"

**After the call.** The end hook or webhook stores the confirmed callback.

**At the agreed time.** Instant Outbound places the call with:

- `agent_variables` holding the previous summary and reason
- `initial_language_name`
- an `initial_bot_message` that refers back to the request, e.g. "Aapne kaha tha shaam ko call karun…"

**Edge cases:** reschedule during the callback, no-answer retries within the window, timezone, holidays. A customer calling in first cancels the pending callback, but that needs inbound.

**Dashboard:** a queue of upcoming callbacks, each showing the caller's original phrase next to the resolved time.

### 2. Compliance stack

**Pre-dial gate.** We control what is streamed into the campaign cohort API, so every contact is checked first:

- Sarvam's DND list, and our consent records.
- Frequency caps.
- The calling window for the sector and the contact's timezone, e.g. RBI 8am–7pm for recovery calls.
- Caller-ID series configuration (140 or 160).

**During the call.** The required disclosures (AI agent, recording) go in the agent prompt.

**Post-call auditor**, run on the webhook transcript:

- Was the disclosure actually spoken?
- Was an opt-out honoured? If so, add the number to DND through the API.
- Was there abusive or threatening collection language?
- Did a dispositioned outcome contradict the transcript?

**Audit trail.** An exportable evidence record for each call.

**Limits.**
- Real NCPR, DLT and 140/160-series checks need telecom-operator or registered-telemarketer access. The prototype checks configuration and uses mock registries.
- Sources disagree on the calling windows. Verify every rule against primary TRAI and RBI texts before presenting it.

### 3. Documents during the call

1. The agent calls `request_document`. The backend sends a WhatsApp or SMS upload link to the caller's phone.
2. The caller uploads a photo while staying on the line.
3. Document AI Extract returns schema fields with confidence and page regions.
4. The agent says "mil gaya, dekh raha hoon" and polls `get_document_result`, which saves the fields into variables. The agent answers from them.

**Unknowns:**
- How long Extract takes on one phone photo, against the 30 s tool limit.
- Whether WhatsApp needs a template message, because the 24 h window may have closed.
- Feature-phone callers can't take part.

### 4. Human takeover and hand-back

Uses the bridge described under Architecture.

- **Monitor.** Live audio plus a live transcript. Transcribe each participant with Saaras streaming in the bridge, because Sarvam's own transcript won't cover the human portion.
- **Take over.** Mute the agent's track in the room and publish the supervisor's microphone.
- **Hand back.** Hang up the agent leg. Call Instant Outbound for the same customer number with the whole conversation summary, including the human portion, in `agent_variables`. The bridge sees an active room for that number in hand-back state and joins the new agent session there instead of ringing the customer.
- **Score the handoff.** Was context passed? How long did the caller wait? Did they have to repeat themselves? What was the reason?

### 5. Keypad (DTMF) input

Callers can speak, so why keypad input?

- **Secrets.** PINs, OTPs and card digits shouldn't be spoken aloud or reach transcripts or the LLM; card-payment rules (PCI) expect keypad capture.
- **Long numbers in noise.**
- **Clean consent evidence:** "press 1 to agree".
- **Calling into other IVRs** that require key presses.
- **Accessibility.**

How:
- **Secure capture.** The bridge pauses the agent's audio and plays a Bulbul prompt. It reads key events from LiveKit SIP, and the backend validates them. The agent's `check_pin` tool gets only a pass or fail.
- **IVR navigation.** The agent's `press_key` tool makes the bridge send the tones.

### 6. Dashboard

- A live calls wall with Monitor, Take over and Hand back actions.
- The callback queue.
- A compliance inbox with flagged calls and their evidence.
- A document viewer: what the caller sent and the extracted fields.
- A handoff log with scores.
- Per-language metrics: task success, wrong-language switches, drop-off.

## Architecture

```
customer phone ⇄ Vobiz SIP trunk ⇄ LiveKit room (Mumbai) ⇄ Sarvam custom SIP trunk
                                        ⇡
                          supervisor console (WebRTC)
our backend: scheduler · compliance gate/auditor · tool endpoints · webhooks · Saaras/105B/Doc AI
```

- **Outbound.**
  1. A Sarvam campaign or Instant Outbound dials the customer's number out through the custom SIP trunk, which points at LiveKit's inbound trunk.
  2. LiveKit routes by the dialed number, dials the real customer through Vobiz, and joins both legs in one room.
  3. Sarvam's logs keep the real customer number.
- **Inbound (later).** A Vobiz number delivers the call into a room. LiveKit dials Sarvam on a number configured on the custom SIP trunk. The start hook loads context.
- **Reuse.** This is the same LiveKit room design as Sabu.
- **Media stays in India.** Host LiveKit and the backend in Mumbai, or check LiveKit Cloud's India region.

## Telephony provider: Vobiz on your own account

| Provider | Individual KYC | Sarvam transfer | Bridge path | DTMF events | Verdict |
|---|---|---|---|---|---|
| **Vobiz** | Yes (Aadhaar/PAN) | Self-serve | SIP trunk and WebSocket `<Stream>` | Unverified | **Pick** |
| Plivo | No (GST, COI or Udyam) | Self-serve | WebSocket stream | Yes, both ways | Runner-up |
| Exotel | Business KYC | Needs applets | Voicebot applet | Yes | If a client already uses it |
| Twilio | — | Not self-serve | Media Streams | Yes | No Indian numbers or India-to-India calls since Aug 2024 |
| Smartflo, Pulse, InTalk | Enterprise sales | Not self-serve | Smartflo streams | — | Too slow for a prototype |

**Vobiz details.**
- **Pricing** is about ₹0.45/min on SIP, or ₹0.65/min plus ₹500/month per number for streaming. Its pages disagree, so check the pricing page.
- **The trial** is an outbound-only sandbox. Inbound needs KYC and a DID; 140 and 160 series numbers need extra approval.
- Sarvam's rented numbers run on Vobiz, so this is the best-trodden path.

## Testing with outbound only

Everything core works before any inbound approval:

- Sarvam custom SIP outbound works immediately.
- Vobiz outbound works in the trial, possibly only to verified numbers.

| Testable outbound-only | Needs inbound |
|---|---|
| Callbacks, compliance, documents during the call, takeover, hand-back (through Instant Outbound), keypad input | Customer dials in, missed-call flows, cancelling a callback on an inbound call, Sarvam inbound hours and known-caller list |

Start the Vobiz KYC and the Sarvam inbound SIP review on day 1, because both take calendar time.

## Build order

0. **Smoke test.** One Instant Outbound call from Sarvam, through the custom SIP trunk, into a LiveKit room, out through Vobiz, to your phone. Verify:
   - the codec, audio both ways, and latency
   - whether DTMF arrives in LiveKit
   - whether the room can mute and unmute the Sarvam leg
   - what the Sarvam call log shows
1. **Callback scheduler**, on Sarvam APIs only.
2. **Compliance gate and auditor**, on Sarvam APIs only.
3. **Bridge:** takeover, hand-back, live transcript with Saaras.
4. **Keypad capture** through the bridge.
5. **Documents during the call.**
6. **Dashboard polish** and per-language metrics.

## Demo (3–5 min, everything on a real phone)

1. **Compliance gate.** A campaign starts, and the gate drops a DND contact and one outside the calling window, with reasons shown.
2. **The call.** A phone rings and the agent speaks in Hindi or Tamil. The caller says "parso shaam 6 ke baad call karna", and the agent confirms a slot that appears in the callback queue.
3. **Documents.** In another call, the caller disputes an amount. The agent sends an upload link, the caller sends a photo of the bill, and the extracted fields show up on the console while the agent responds.
4. **Takeover.** The caller gets upset, and the supervisor clicks Take over and talks. Then they click Hand back, and the agent resumes with full context: "Maine Priya ji se baat sun li…"
5. **Keypad capture.** The agent asks for a PIN by keypad. The console shows "verified", and no digits appear in the transcript.
6. **The callback.** It fires at the agreed time and the agent refers back to the earlier call. The post-call auditor shows the disclosure checked and the evidence record.

## Later scope (gaps nobody fills well)

- Simulated test callers by dialect: Bhojpuri-accented Hindi, Kongu Tamil, feature-phone audio, street noise, adjustable Hindi–English mixing.
- Entity accuracy tests: lakh and crore, PIN codes, Aadhaar and PAN digits.
- Failed calls turned into regression tests and proposed prompt diffs (Retell Conductor and ElevenLabs Architect do this). This requires checking whether an API can edit an agent's config.
- One thread across WhatsApp and voice.
- Indian telephony health: answer rates by carrier and telecom circle, spam-flag detection.
- Integration with QA tools. Hamming, Cekura, Roark and Bluejay don't integrate with Sarvam.
- Write-back to named CRMs (LeadSquared, Zoho) with consistency checks on dispositions.

## Open questions

- Does Sarvam's custom SIP trunk accept the LiveKit leg, and which codec does it use?
- Does DTMF pass end to end?
- What does the Sarvam agent do after a transfer?
- Can an API edit an agent's config?
- How long does Extract take on one phone photo?
- Does Vobiz's WebSocket stream emit DTMF?
- Verify the TRAI and RBI calling windows and disclosure rules from primary sources.

## Sources

- **Sarvam:**
  - [Docs index](https://docs.sarvam.ai/voice-agents/llms.txt)
  - [Call transfer](https://docs.sarvam.ai/voice-agents/build/tools/call-transfer)
  - [Run-time](https://docs.sarvam.ai/voice-agents/build/run-time)
  - [Custom SIP](https://docs.sarvam.ai/voice-agents/deploy/telephony/custom-sip)
  - [Rent from Sarvam](https://docs.sarvam.ai/voice-agents/deploy/telephony/rent-from-sarvam)
  - [Instant Outbound](https://docs.sarvam.ai/voice-agents/api/instant-outbound/create)
  - [Stream cohort](https://docs.sarvam.ai/voice-agents/api/campaigns/cohorts/stream)
  - [Hooks](https://docs.sarvam.ai/voice-agents/build/on-start-on-end-hooks)
  - [API tool](https://docs.sarvam.ai/voice-agents/build/tools/https-tool)
  - [Python SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/python)
  - [DND](https://docs.sarvam.ai/voice-agents/deploy/campaigns/dnd)
  - [Document AI Extract](https://docs.sarvam.ai/api/api-guides-tutorials/document-intelligence/how-to/extract)
- **Competitors:**
  - [Retell Dialer](https://www.retellai.com/changelog/retell-dialer)
  - [Retell transfer](https://docs.retellai.com/build/single-multi-prompt/transfer-call)
  - [Retell Conductor](https://www.retellai.com/blog/introducing-conductor)
  - [ElevenLabs testing](https://elevenlabs.io/docs/eleven-agents/customization/agent-testing)
  - [Vapi monitors](https://docs.vapi.ai/observability/monitoring-quickstart)
  - [Bolna batch calling](https://bolna.ai/docs/batch-calling)
  - [Ringg post-call](https://docs.ringg.ai/whatsapp/post-call-tools)
  - [SquadStack TRAI](https://www.squadstack.ai/en/blog/is-ai-voice-calling-trai-compliant-outbound-rules-in-india)
  - [India regulatory map](https://www.caller.digital/blog/voice-ai-india-regulatory-map-2026)
- **Telephony:**
  - [Vobiz developer guide](https://www.vobiz.ai/resources/guides/vobiz-developer-guide-api-setup-to-production/)
  - [Vobiz FAQ](https://docs.vobiz.ai/faq)
  - [Plivo India](https://www.plivo.com/docs/voice/concepts/india-calling)
  - [Plivo streaming](https://www.plivo.com/docs/voice-agents/audio-streaming/concepts/audio-streaming-guide)
  - [Exotel AgentStream](https://developer.exotel.com/docs/agentstream/websocket-protocol)
  - [Twilio India](https://www.twilio.com/en-us/guidelines/in/voice)
  - [LiveKit telephony](https://docs.livekit.io/telephony/)

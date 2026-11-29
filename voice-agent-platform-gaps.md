# Sarvam Voice Agents: platform feature gaps

Research checked November 29, 2026. Compares the Sarvam Voice Agents dashboard (formerly Samvaad) with ElevenLabs Agents, Vapi, Retell, Bland, Synthflow, LiveKit and Pipecat Cloud, the Indian platforms (Bolna, Ringg, SquadStack, Gnani Inya, Exotel, Smallest Atoms), and standalone voice QA tools (Hamming, Cekura, Coval, Roark, Bluejay). Covers only platform features, not model quality or language coverage. Most competitor claims come from vendor docs or blogs. Sarvam claims come from [docs.sarvam.ai/voice-agents](https://docs.sarvam.ai/voice-agents/llms.txt) and the [changelog](https://docs.sarvam.ai/changelog).

## Sarvam has more than expected

These are already present, so they are not gaps:

- **Versioning:** Draft, Committed and Deployed, with rollback.
- **Genie and knowledge base:** Genie, an AI copilot, builds agents and suggests edits. The knowledge base does retrieval with reranking.
- **Tools:** HTTP tools, MCP tools, mock tools, and start and end hooks.
- **Built-in tools:** end call, cold transfer, voicemail detection and language switch.
- **Conversation settings:** interruptions, sensitivity, eagerness, silence nudges, background ambience and ASR hotwords.
- **Telephony:**
  - Bring your own carrier: Exotel, Twilio, Plivo, Tata Smartflo, Vobiz or custom SIP.
  - Rented numbers, number groups with rotation, and inbound hours.
- **Campaigns:**
  - CSV or API contact lists, scheduling, allowed days and hours.
  - Retries by outcome, pause and resume, and an org-wide DND list.
- **Test suites:** simulated callers judged by an LLM, with AI-generated starter tests. Each run costs ₹2.
- **Experiments (beta):** A/B splits across 2–5 versions, for outbound only.
- **Analytics:** tabs for connectivity, engagement, tools and goals, plus a turn-level Log Analyser.
- **Boards:** SQL dashboards with AI-written SQL and scheduled alerts.
- **Data out:** signed webhooks with retries, CSV export up to 1M rows, and scheduled S3 or SFTP export.
- **Data controls:** a secrets vault, bring-your-own encryption keys, and per-workspace data retention.

## Gaps against competitors

For each gap, "Build outside?" says whether a companion product could add it through Sarvam's public APIs, webhooks and SDK. A product outside Sarvam can't change Sarvam's dashboard, so gaps inside the runtime stay Sarvam's to fix.

| Gap in Sarvam | Who has it | Build outside? |
|---|---|---|
| **Improving the agent from a failed call:** turn a bad call into a regression test and a proposed prompt diff | Retell Conductor, ElevenLabs Architect, Roark, Hamming | **Yes.** Read the call through the logs API and create a test through the Tests API. Committing the change depends on whether an agent config API exists (unverified). |
| **Automatic regression before deploy:** run tests on every commit and block promotion | Vapi GitOps, Coval and Cekura in CI | **Yes**, through the Tests API |
| **Voice tests:** noise, interruptions, phone-line audio. Sarvam's tests look text-based (unverified). | Hamming, Cekura, Bluejay, Roark | **Yes.** Call the agent through the SDK or a phone line, playing a Bulbul-voiced caller with mixed-in noise. |
| **Per-stage latency** (ASR, LLM, TTS) and **cost per call** | LiveKit Insights, Bluejay, Vapi | **Partly.** Depends on which timings the logs API exposes. |
| **Built-in sentiment and QA scorecards** | Vapi Scorecards, SquadStack, Synthflow BELL | **Yes**, from transcripts and recordings |
| **Threshold alerts with root-cause analysis** | Vapi Monitors | **Partly.** Boards already has alerts, but not root-cause analysis. |
| **Warm transfer:** the human hears a summary or a bot briefs them, with the option to hand the caller back. Human handover is enterprise-only. | Retell, Exotel, SquadStack | **Hard.** Needs a telephony bridge that Sarvam doesn't control. |
| **DTMF keypad input and navigating IVR menus** (listed as "planned") | ElevenLabs, Vapi, Retell | **No.** It's inside the runtime. |
| **Visual flow builder and multi-agent handoff** ("planned") | All global platforms | **No.** It's inside the runtime. |
| **WhatsApp agents and post-call WhatsApp messages** (enterprise-only) | Ringg, Bolna Workflows | **Yes**, with webhooks and the WhatsApp Cloud API |
| **Named CRM write-back** (LeadSquared, Zoho, Salesforce) | SquadStack, Ringg, Retell, Bland | **Yes**, through webhooks |
| **Memory across calls for each contact** | Bland, Retell | **Partly**, by injecting it through start hooks and variables |
| **Dialer compliance checks before dialing** | Retell Dialer (US TCPA rules) | **Yes**, through the campaign streaming API |
| **Audit logs, detailed RBAC, white-label sub-accounts** | Synthflow, ElevenLabs | **No.** These are Sarvam platform features. |

## Gaps nobody covers well

- **India dialing compliance (TRAI):**
  - Before dialing: checks against the national do-not-call registry, DLT header and template, calling window by sector (RBI 8am–7pm for collections), and 140/160-series numbers.
  - After the call: checks for AI disclosure, consent and opt-out.
  - An audit trail. SquadStack offers this only as guidance or a managed service, and Sarvam's docs say compliance is the customer's responsibility.
- **Dialect-level simulated callers:** Bhojpuri-accented Hindi, Kongu Tamil, Hyderabadi Urdu, feature-phone audio, street and household noise. Cekura and Bluejay claim support for languages and Hinglish, not dialects or Indian line conditions.
- **Adjustable code-mixing in test personas:** 30% vs 70% English, Hindi typed in Latin script, English numbers inside Hindi.
- **Indian entity testing:** lakh and crore amounts, PIN codes, Aadhaar and PAN read digit by digit, regional calendars. Recognition accuracy checked for each entity.
- **Quality dashboard per language and dialect:** wrong-language switches, drop-off and task success for each language.
- **WhatsApp and voice in one thread:** missed call, callback, voice call, WhatsApp summary or payment link, with the 24-hour messaging window handled.
- **Testing payments made during a call and tracking conversion:** from UPI link sent to paid, by language.
- **Checking dispositions before CRM write-back:** confirm the extracted outcome matches the transcript before it is written to LeadSquared or Zoho.
- **Indian telephony health:** answer rate by carrier and telecom circle, spam-flag detection, and rotation advice across Exotel, Plivo and Vobiz.
- **Scoring the handoff to a human:** whether context was passed, wait time, whether the customer had to repeat themselves, and why calls were handed over, by language.
- **Native integration with QA tools:** no standalone QA vendor integrates with Sarvam.

## Sources

- **Sarvam:**
  - [versioning](https://docs.sarvam.ai/voice-agents/build/agent/versioning)
  - [tests](https://docs.sarvam.ai/voice-agents/build/tests)
  - [experiments](https://docs.sarvam.ai/voice-agents/deploy/experiments)
  - [campaigns](https://docs.sarvam.ai/voice-agents/deploy/campaigns/create-campaign)
  - [DND](https://docs.sarvam.ai/voice-agents/deploy/campaigns/dnd)
  - [call transfer](https://docs.sarvam.ai/voice-agents/build/tools/call-transfer)
  - [run-time (DTMF planned)](https://docs.sarvam.ai/voice-agents/build/run-time)
  - [analytics](https://docs.sarvam.ai/voice-agents/monitor/agent-analytics)
  - [boards](https://docs.sarvam.ai/voice-agents/monitor/boards)
  - [webhooks](https://docs.sarvam.ai/voice-agents/api/webhook-configs/overview)
- **Global:**
  - [Retell Dialer](https://www.retellai.com/changelog/retell-dialer)
  - [Retell Conductor](https://www.retellai.com/blog/introducing-conductor)
  - [Retell transfer](https://docs.retellai.com/build/single-multi-prompt/transfer-call)
  - [ElevenLabs versioning](https://elevenlabs.io/docs/eleven-agents/operate/versioning)
  - [ElevenLabs experiments](https://elevenlabs.io/docs/eleven-agents/operate/experiments)
  - [ElevenLabs testing](https://elevenlabs.io/docs/eleven-agents/customization/agent-testing)
  - [Vapi monitors](https://docs.vapi.ai/observability/monitoring-quickstart)
  - [Vapi scorecards](https://docs.vapi.ai/observability/scorecard-quickstart)
  - [Vapi GitOps](https://github.com/VapiAI/gitops)
  - [LiveKit observability](https://docs.livekit.io/agents/observability/)
- **India:**
  - [Bolna batch calling](https://bolna.ai/docs/batch-calling)
  - [Ringg post-call tools](https://docs.ringg.ai/whatsapp/post-call-tools)
  - [SquadStack TRAI](https://www.squadstack.ai/en/blog/is-ai-voice-calling-trai-compliant-outbound-rules-in-india)
  - [Gnani + Razorpay](https://www.business-standard.com/technology/tech-news/gnani-ai-razorpay-launch-agentic-ai-platform-for-in-call-upi-payments-126022600639_1.html)
  - [regulatory map](https://www.caller.digital/blog/voice-ai-india-regulatory-map-2026)
- **QA tools:**
  - [Hamming](https://hamming.ai/product/automated-testing)
  - [Cekura multilingual](https://www.cekura.ai/blogs/cekura-multilingual-voice-ai-testing)
  - [Roark replay](https://www.ycombinator.com/launches/Mnq-roark-the-observability-testing-platform-for-voice-ai)
  - [Bluejay](https://getbluejay.ai/resources/multilingual-automated-voice-agent-testing-bluejay-vs-cekura)

## Feasibility of the shortlisted additions

Checked against the Sarvam docs on November 29, 2026. Two limits shape everything below:

- **Audio only after start.** The Python SDK sends only audio during a session: `send_audio`. There is no documented way to send text, change context, send an image, or mute the agent mid-session. Agent variables are set when a session starts.
- **Tools are synchronous.** HTTP tools have a 30 s maximum wait and can save reply fields into variables. The docs describe no way to run a long or background task.

[Python SDK](https://docs.sarvam.ai/voice-agents/deploy/sdks/python) · [API tool](https://docs.sarvam.ai/voice-agents/build/tools/https-tool)

### Callback scheduling that understands the caller

**Feasible, low risk, about 2–3 days.**

Sarvam has no field to schedule a callback, either on [Instant Outbound](https://docs.sarvam.ai/voice-agents/api/instant-outbound/create) or per contact in [campaign cohorts](https://docs.sarvam.ai/voice-agents/api/campaigns/cohorts/stream). Both accept agent variables and per-call overrides for the opening message and language. We own the scheduler:

- **Capture during the call.** The agent fills output variables for the callback request, the caller's exact words, the reason and the language. An HTTP tool `propose_callback` resolves phrases like "parso shaam", "Diwali ke baad", "6 ke baad, Sunday nahi" into a time slot. It clamps the slot to allowed calling hours and the DND list, so the agent can confirm it on the call: "Toh Thursday shaam 6:30, theek hai?"
- **Store after the call.** The callback is stored from the end-of-call hook or webhook.
- **Place the callback.** At the agreed time, Instant Outbound places the call with the earlier summary in `agent_variables`, the caller's language as `initial_language_name`, and an opening line that refers back to the request.
- **Cancel when the caller calls first.** If the caller phones in before the callback, the inbound start hook finds the pending callback and cancels it.

### Understanding documents during a call

**Feasible through a side channel, medium risk, about 3–4 days.**

The agent cannot receive images. Instead:

1. The agent calls `request_document`. Our backend sends a WhatsApp or SMS upload link.
2. The caller sends a photo while staying on the line.
3. The backend runs [Document AI Extract](https://docs.sarvam.ai/api/api-guides-tutorials/document-intelligence/how-to/extract), which returns fields, confidence and page regions.
4. The agent says "mil gaya, dekh raha hoon" and polls `get_document_result`. That tool saves the fields into variables, and the agent then answers from them.

Unknowns:
- How long Extract takes on a single phone photo. Its async jobs must fit the 30 s tool limit or be polled.
- Whether WhatsApp needs a template message, because the 24-hour window may have closed.
- Whether a feature-phone caller can take part at all.

### Human takeover mid-call, then hand back to the agent

**Feasible only if we control the call audio, higher risk, about 5–7 days. We already have a large part of this.**

What Sarvam offers:
- **Native transfer is one-way.** It bridges the call to a phone number or SIP URI (SIP REFER, or a bridged transfer on request).
- **Not documented:** context headers, and what the agent does after the transfer.
- **Human handover is enterprise-only.**

[Call transfer](https://docs.sarvam.ai/voice-agents/build/tools/call-transfer) · [Run-time](https://docs.sarvam.ai/voice-agents/build/run-time)

**Approach: a bridge between the phone line and the Sarvam session.** The Python SDK already behaves like a bridge, with `send_audio` in and `audio_callback` out. `circuit.py` already relays audio per participant and transcribes each person with Saaras.

1. **Monitor.** The supervisor hears the caller and the agent live, with a live transcript.
2. **Take over.** The bridge stops sending audio to the Sarvam session, mutes the agent's audio, and connects the supervisor's microphone to the caller.
3. **Hand back.** The bridge closes the old session and starts a new one. Its variables carry a summary of the whole conversation, including the human's part, and an opening line such as "Main wapas aa gayi hoon, ab payment link bhejti hoon…". A fresh session is needed because context can't be changed mid-session.

**Keeping Sarvam's campaigns and dialing.** Leave the first call leg on Sarvam's telephony. Bind the transfer target to a variable, for example `sip:handoff-{token}@bridge`. Sarvam then transfers the call into our bridge, and our bridge opens the human leg and later the new agent session. The token correlates the call, since context headers aren't documented.

**Costs:**
- An extra media hop: estimated 50–150 ms, not measured.
- Phone audio at 8 kHz has to be resampled.
- Once a call reaches the bridge, Sarvam's own transfer and voicemail handling no longer apply.

### Compliance stack

**Feasible, low technical risk, about 3–4 days. The risk is getting the law right.**

| Stage | What it does |
|---|---|
| **Pre-dial gate** | We control what goes into the campaign stream, so we check every contact before it reaches the cohort API: [Sarvam's DND list](https://docs.sarvam.ai/voice-agents/deploy/campaigns/dnd), consent records, frequency caps, and calling hours for the sector and the contact's time zone. |
| **During the call** | Required disclosures (AI, recording) are added to the prompt. |
| **Post-call auditor** | Runs on the webhook transcript. Confirms the disclosures were spoken, catches an opt-out and adds the number to DND through the API, and flags threatening or abusive collection language under RBI fair-practice rules. |
| **Audit trail** | An exportable record for each call. |

**Limits:**
- Checking the real national do-not-call registry (NCPR), DLT and 140/160 number series needs telecom-operator or registered-telemarketer access, so the prototype checks configuration and uses mocked lists.
- Sources disagree on the calling windows. Verify every rule against TRAI and RBI texts before shipping.

### Keypad (DTMF) input

**Planned by Sarvam. Feasible only through the same bridge, about 2–3 days once the bridge exists.**

The caller can speak, but keypad input still matters in these cases:

- **Secrets.** PINs, OTPs and card numbers shouldn't be spoken aloud, or end up in transcripts or the LLM. Payment-card rules (PCI-DSS) expect masked keypad capture.
- **Long numbers in noise.** Account numbers, Aadhaar and amounts are where speech recognition errors cost the most. Keypad entry is exact.
- **Recorded consent.** "Press 1 to agree" is cleaner evidence than a spoken "haan".
- **Calling into other IVRs.** An outbound agent calling a bank, insurer or vendor has to press keys to reach the right person.
- **Caller choice.** Speech-impaired callers, people in public, and feature-phone users used to "press 1".

**How:**
- **Secure capture.** The bridge pauses the agent's audio, plays a Bulbul prompt, and reads the keys from the SIP stream (RFC 2833 or SIP INFO). Our backend validates the digits. The agent's `check_pin` tool returns only a pass or fail, so the digits never reach Sarvam.
- **Navigating IVRs.** The agent's `press_key` tool makes the bridge send the tones.

### Summary

| Addition | Native support | Our approach | Risk |
|---|---|---|---|
| Callback scheduling | No scheduling field | Scheduler using tools, hooks and Instant Outbound | Low |
| Documents during a call | Audio only | WhatsApp or SMS upload, Document AI, polling tool | Medium |
| Human takeover and hand-back | One-way transfer; handover is enterprise-only | Our audio bridge plus a new session with a summary | Medium–high |
| Compliance | DND list only | Pre-dial gate and post-call auditor | Low (tech), legal accuracy |
| Keypad input | Planned | Same audio bridge | Medium |

Takeover and keypad input both depend on the bridge, and the bridge reuses the Circuit relay. Callbacks and compliance work entirely through Sarvam's public APIs.

### Telephony setup for the bridge

**With a rented Sarvam number.** Sarvam runs the phone line and gives you no SIP credentials. Callbacks, compliance and documents during a call all work on it unchanged. The bridge can join the call only after a transfer:

- The agent transfers to a number or SIP URI that points at the bridge. The [transfer docs](https://docs.sarvam.ai/voice-agents/build/tools/call-transfer) support Vobiz, including rented numbers. Whether a SIP URI destination works on a rented number is not verified.
- No live listening, supervisor-forced takeover or keypad capture is possible before the agent transfers.

[Rent from Sarvam](https://docs.sarvam.ai/voice-agents/deploy/telephony/rent-from-sarvam)

**With the bridge as Sarvam's custom SIP carrier (recommended for takeover).**

- **Setup:** Sarvam's [custom SIP trunk](https://docs.sarvam.ai/voice-agents/deploy/telephony/custom-sip) supports IP allowlist, digest or registration. Inbound goes to `15.206.201.21:5060`, with failover at `65.0.228.209`. Point that trunk at our bridge, and connect the bridge to a licensed Indian SIP provider (Vobiz, Exotel, Tata) that owns the numbers.
- **What Sarvam keeps:** campaigns, inbound deployments and analytics.
- **What the bridge gets:** the whole call, so it can listen, take over, collect keypad input and hand back.
- **Hand-back:** a new inbound session whose start hook loads the conversation summary.
- **Requirements:**
  - One number on our own trunk.
  - The bridge acts as a SIP back-to-back user agent (B2BUA) with a public IP.
  - The bridge must accept SIP REFER or ask Sarvam for bridged transfer.
  - Sarvam reviews new inbound SIP setups in 24–48 hours.

**For the prototype.** A browser caller through the Python SDK needs no number and shows takeover, keypad input and hand-back end to end. Add the SIP trunk path once the flow works.

### Decision: stay on the phone network

Sarvam Voice Agents is built around phone numbers, and every gap above is a phone problem, so customers reach the agent by phone. The only web surface is the supervisor console. The bridge is a LiveKit SIP room that sits between the carrier and Sarvam's custom SIP trunk:

```
customer phone ⇄ Vobiz SIP trunk ⇄ LiveKit room ⇄ Sarvam (custom SIP, 15.206.201.21)
                                        ⇡
                          supervisor console (WebRTC)
```

- **Inbound.** Vobiz delivers the call into a room. LiveKit dials Sarvam on a number configured on the custom SIP trunk, which joins the agent as a SIP participant.
- **Outbound.** A Sarvam campaign dials through the custom SIP outbound trunk into LiveKit. LiveKit then dials the customer through Vobiz. Sarvam keeps campaigns, inbound deployments and analytics.
- **Takeover.** Mute the agent's track and publish the supervisor's microphone.
- **Keypad input.** LiveKit SIP raises an event for each key press.
- **Hand-back.** Hang up the agent leg and dial Sarvam again. The start hook loads the summary, keyed by the call token.
- **Documents.** A WhatsApp upload link goes to the caller's smartphone.
- **Reuse.** This is the same LiveKit room design proposed for Sabu, so both prototypes share the infrastructure.
- **To verify:**
  - Sarvam accepts the LiveKit leg.
  - The custom SIP trunk and LiveKit use a common codec.
  - Media stays in India; host in Mumbai.
  - The 24–48 hour inbound review.

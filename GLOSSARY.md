# Glossary

Language of the voice agent ops layer: the product that sits alongside Sarvam Voice Agents and adds call control, scheduling, compliance and a supervisor console.

## People

**Supervisor**: anyone signed in to the console. There is one role; every supervisor can see and act on every call.
_Avoid_: admin, operator, agent (an agent is the AI)

**Caller**: the person on the phone with the agent, whoever dialled. The **Contact** is that person's record.
_Avoid_: customer, user (Sarvam uses "user" for the caller; we don't)

## Agents

**Agent**: a Sarvam voice agent as our console knows it, plus the capabilities switched on for it. The conversation itself (prompt, voice, knowledge) is still built in Sarvam.
_Avoid_: bot, app (Sarvam's API calls it an app)

**Capability**: one of our add-ons that can be switched on for an agent: callbacks, documents, takeover, keypad input. A capability is **installed** when the agent in Sarvam has the tools, variables and prompt text it needs.

**Compliance policy**: the rules every call must satisfy, regardless of agent: sector calling windows, our suppression list, frequency caps, required disclosures.

## Calls

**Dial list**: a set of contacts a supervisor wants called by an agent. Every contact passes the pre-dial gate before it is handed to Sarvam.
_Avoid_: campaign (a campaign is Sarvam's dialling run that the allowed contacts are streamed into)

**Call now**: dialling a single contact immediately, after the gate.

**Callback**: a call the caller asked for, at a time they described in their own words, which the system places later. It keeps the caller's original phrase next to the resolved time.
_Avoid_: retry (a retry is an automatic re-dial after no answer, not a request from the caller)

**Takeover**: a supervisor replacing the agent's voice on a live call. The caller hears the supervisor; the agent is silenced.
_Avoid_: transfer (Sarvam's transfer is one-way and ends the agent's part)

**Hand-back**: returning a call from the supervisor to the agent after a takeover. The agent resumes knowing what was said during the takeover.

**Bridge**: our point in the media path between the phone carrier and Sarvam. It is what makes monitoring, takeover, hand-back and keypad capture possible.

## Compliance

**Pre-dial gate**: the check every contact passes before it can be dialled. It returns allow or block, with a reason.

**Calling window**: the hours in which a sector may call a contact, in the contact's own time zone.

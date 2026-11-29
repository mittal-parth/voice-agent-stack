# Spike S: bridge smoke test

Runs alongside Phase 0. Throwaway code under `spikes/bridge/`. Track D starts only if this passes.

## Steps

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

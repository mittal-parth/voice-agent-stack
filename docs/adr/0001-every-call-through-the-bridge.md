# Every call goes through our bridge

Sarvam dials out over its custom SIP trunk into our LiveKit room, and LiveKit dials the caller through Vobiz. We don't use Sarvam's native Vobiz connection. Only a call that passes through media we control can be monitored, taken over, handed back or used for keypad capture. The cost is an extra media hop and owning the SIP setup.

## Consequences

- Sarvam's native Vobiz connection stays configured as a fallback, so callbacks, compliance and documents keep working if the bridge is down.
- Hand-back uses Instant Outbound, and the bridge catches that call and joins it to the existing room, because Sarvam custom-SIP inbound needs a 24–48 h review. Once inbound is approved, switch hand-back to LiveKit dialling Sarvam.
- The bridge only adds Vobiz minutes if a call has more than one Vobiz leg. Development uses a browser softphone in place of the Vobiz leg.

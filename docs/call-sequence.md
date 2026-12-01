# One Harbor call, from the first ring to the callback

A supervisor uses **Call now** to help a caller review an electricity bill. The caller gives keypad consent, uploads a photo, speaks to the supervisor, and agrees to a follow-up. The diagrams follow that one phone call and its scheduled callback. A linked, committed Sarvam agent has the Harbor tools enabled.

## Who does what

| Party | Job in this call |
| --- | --- |
| Supervisor browser | Starts the call, shows the transcript and bill QR, and lets the supervisor listen or speak. |
| Caller’s phone | Answers the carrier call, sends keypad tones, and opens the upload page in its browser. |
| Harbor on Vercel | Runs the console and API. Checks policy, handles tools and uploads, and writes call records. |
| Supabase | Auth signs in supervisors. Postgres stores jobs, offers, transcripts, and evidence. Storage holds bill photos. |
| Amazon Lightsail | Runs the Python bridge during the call. Separate systemd timers call Harbor’s document and callback endpoints about every 10 seconds after each run finishes. |
| LiveKit | Hosts the room where the bridge, phone leg, and supervisor browser exchange audio. It also carries keypad events and supervisor controls. |
| Vobiz | Dials the handset and carries phone audio and keypad tones over the SIP trunk. |
| Sarvam | Voice Agents runs the conversation. Sarvam models help the bridge transcribe, summarize, and speak during takeover. Document AI reads the bill. |

SIP connects LiveKit to the phone carrier. MCP is how the Sarvam agent calls Harbor’s tools. A room RPC is a request the browser sends to the bridge through LiveKit.

## 1. Start the call and open the live transcript

The supervisor signs in through Supabase Auth. Harbor uses the linked agent’s committed version and checks the calling window, suppression list, and recent attempts. The Lightsail worker asks Harbor for work over HTTPS. Harbor claims an eligible job in Postgres and gives it to the worker. LiveKit dials through Vobiz, and the worker starts the Sarvam voice session after pickup.

```mermaid
%%{init: {"sequence": {"actorMargin": 28, "width": 106, "wrap": true, "mirrorActors": false}}}%%
sequenceDiagram
    actor S as Supervisor browser
    participant H as Harbor on Vercel
    participant DB as Supabase
    participant W as Bridge on Lightsail
    participant L as LiveKit
    participant V as Vobiz
    actor C as Caller handset
    participant A as Sarvam Voice Agent

    S->>H: Open console with a signed-in session
    H->>DB: Verify the Supabase Auth session
    S->>H: Call now with linked agent and phone number
    H->>DB: Read call policy, opt-outs, and recent attempts
    H->>DB: Save the pre-dial decision
    alt Policy allows this call
        H->>DB: Queue the bridge job with the allowed decision
        H-->>S: Call queued
        W->>H: Poll POST /api/bridge/calls with bridge credential
        H->>DB: Claim a queued job with a conditional update
        H-->>W: Job ID, number, agent version, and capabilities
        W->>W: Check the job has not expired
        W->>L: Join call room and request an outbound SIP participant
        L->>V: Dial through the SIP trunk
        V->>C: Ring the handset
        C-->>V: Answer
        V-->>L: Phone leg connected
        L-->>W: Caller is connected
        W->>A: Start voice SDK session with harbor_call_id
        W->>L: Mark the answered call visible to supervisors
        S->>H: Open Live calls and request room access
        H->>DB: Check supervisor session and active job
        H->>L: Find the live room
        H-->>S: Return a room-scoped token with no mic permission
        S->>L: Join the room for transcript and optional audio
        C->>V: Ask for help with the electricity bill
        V->>L: Carry phone audio
        L->>W: Deliver caller audio
        W->>A: Stream caller audio
        A-->>W: Send agent audio and transcript events
        W-->>L: Publish agent reply audio
        L-->>V: Send reply to the phone leg
        V-->>C: Play reply on the handset
        S->>L: Request new transcript turns over room RPC
        L->>W: Ask bridge for transcript updates
        W-->>L: Return new turns
        L-->>S: Deliver transcript and optional audio
    else Policy blocks this call
        H-->>S: Show why the call was blocked
    end
```

## 2. Capture keypad consent and read the bill

The agent gives the call notices and asks whether the caller agrees to continue. The caller says yes, then presses **1** at the bridge’s prompt. The bridge pauses the normal agent audio during capture and sends back a consent result. The transcript can show that the caller gave consent. PIN verification is another use of the keypad mechanism and returns pass or fail. The [keypad implementation](../spikes/bridge/keypad.py) also handles sending tones to phone menus.

For the bill, the agent asks Harbor to make a request. The console shows a QR code and the caller opens the signed link. Harbor accepts a single JPG or PNG up to 4 MB. The link expires after 15 minutes. The upload route can start extraction after responding, and the Lightsail timer keeps the job moving. The bill record uses the Harbor call ID, so a new Sarvam session during the same phone call can still read it.

```mermaid
%%{init: {"sequence": {"actorMargin": 28, "width": 106, "wrap": true, "mirrorActors": false}}}%%
sequenceDiagram
    actor C as Caller phone
    participant V as Vobiz
    participant L as LiveKit
    participant W as Bridge on Lightsail
    participant A as Sarvam Voice Agent
    participant H as Harbor on Vercel
    participant DB as Supabase
    actor S as Supervisor browser
    participant T as Lightsail document timer
    participant D as Sarvam Document AI

    Note over C,A: Spoken turns use Vobiz, LiveKit, and the bridge as shown above.
    A->>H: MCP request_keypad_consent with call ID
    H->>DB: Check active call and queue keypad request
    W->>H: Poll /api/bridge/keypad for this call
    H-->>W: Return the consent request
    W->>W: Pause ordinary agent audio
    W->>L: Publish prompt to phone leg
    L->>V: Send prompt audio
    V-->>C: Play prompt
    C->>V: Press 1
    V->>L: Forward keypad tone
    L->>W: Deliver keypad event from the phone leg
    W->>W: Restore ordinary agent audio
    W->>H: Report consent result
    H->>DB: Save result for the pending tool
    H-->>A: Return consent confirmed

    A->>H: MCP request_document with the same call ID
    H->>DB: Create or reuse the bill request for this call
    H-->>A: Ask caller to scan the bill QR
    S->>H: Check bill status for the live call
    H-->>S: Show QR with the signed upload URL
    C->>H: Open QR link and submit bill photo
    H->>DB: Check request and save photo in private Storage
    H-->>C: Show that the upload was received
    H->>DB: Claim document work and read photo
    H->>D: Submit photo and requested bill fields
    D-->>H: Return extraction job ID
    H->>DB: Save extraction job ID
    loop Until the document finishes or expires
        T->>H: Authenticated POST /api/cron/documents
        H->>DB: Claim due document work
        H->>D: Check job and fetch results when ready
        D-->>H: Return job status or extracted fields
        H->>DB: Save progress or available fields
    end
    A->>H: MCP get_document_result after caller says it is uploaded
    H->>DB: Look up the bill for the same call
    alt Extraction is ready
        H-->>A: Return available bill number, amount due, and due date
        A-->>C: Read the fields Harbor returned
        S->>H: Refresh bill status
        H-->>S: Show the same extracted fields
    else Extraction is still running
        H-->>A: Return pending after a short wait
        A-->>C: Ask caller to wait before checking again
    end
```

## 3. Let the supervisor speak and hand the call back

The browser sends a room command to the bridge. The bridge pauses the agent and grants mic permission to the supervisor taking over. The bridge transcribes the caller and the supervisor during the takeover. On hand-back it revokes the mic grant and sends a spoken recap privately to the Sarvam session, starting a fresh session if needed. The caller stays on the same Vobiz phone leg.

```mermaid
%%{init: {"sequence": {"actorMargin": 28, "width": 106, "wrap": true, "mirrorActors": false}}}%%
sequenceDiagram
    actor S as Supervisor browser
    participant L as LiveKit
    participant W as Bridge on Lightsail
    participant V as Vobiz
    actor C as Caller handset
    participant M as Sarvam models
    participant A as Sarvam Voice Agent

    Note over S,A: Caller asks for a supervisor during bill review.
    S->>L: Send Take over call command
    L->>W: Deliver command with supervisor identity
    W->>W: Check capability and current speaker, then pause agent audio
    W->>L: Grant this supervisor permission to publish audio
    S->>L: Publish microphone audio
    L->>V: Carry the supervisor’s audio to the phone leg
    V-->>C: Play the supervisor’s reply
    C->>V: Tell the supervisor what changed on the bill
    V->>L: Carry caller audio
    L-->>S: Play the caller in the browser when speaker is on
    L->>W: Deliver both speakers’ audio for transcription
    W->>M: Transcribe caller and supervisor turns
    M-->>W: Return transcript text
    S->>L: Request new transcript turns
    L->>W: Ask bridge for the latest turns
    W-->>L: Return new caller and supervisor turns
    L-->>S: Deliver transcript updates

    S->>L: Send Hand back command
    L->>W: Deliver command from the active supervisor
    W->>L: Remove the supervisor’s mic permission
    W->>M: Summarize the conversation and turn the recap into audio
    M-->>W: Return recap audio
    opt Voice session ended during takeover
        W->>A: Start another voice session with the same Harbor call ID
    end
    W->>A: Send the recap as private audio
    A-->>W: Respond after hearing the recap
    W->>L: Restore ordinary agent audio
    L->>V: Carry the agent’s reply on the same phone leg
    V-->>C: Caller hears the agent again
```

## 4. Confirm the callback and finish the first call

The caller asks for tomorrow morning and then changes the time to 11 a.m. IST. Harbor keeps the caller’s words and resolves them to a specific date and time. The agent reads back the revised offer. Harbor requires a fresh affirmative caller turn tied to that offer. After hang-up, Harbor saves the transcript and audits the call. A valid confirmed callback becomes a queue entry if the audit finds no opt-out.

```mermaid
%%{init: {"sequence": {"actorMargin": 28, "width": 106, "wrap": true, "mirrorActors": false}}}%%
sequenceDiagram
    actor C as Caller handset
    participant V as Vobiz
    participant L as LiveKit
    participant W as Bridge on Lightsail
    participant A as Sarvam Voice Agent
    participant H as Harbor on Vercel
    participant DB as Supabase Postgres
    actor S as Supervisor browser

    Note over C,A: The agent reads each offer back over the same live audio path.
    C->>A: Ask for tomorrow morning
    A->>H: MCP propose_callback with original phrase and language
    H->>DB: Store precise slot and offer ID on the call job
    H-->>A: Return exact time and words to read back
    A-->>C: Offer a specific time tomorrow morning
    C->>A: Change it to tomorrow at 11 a.m. IST
    A->>H: MCP resolve_callback with cancel
    H->>DB: Clear the first offer
    A->>H: MCP propose_callback for the new phrase
    H->>DB: Save the replacement offer
    H-->>A: Return revised time and offer ID
    A-->>C: Read back the revised time
    C->>V: Say yes to the revised offer
    V->>L: Carry caller audio
    L->>W: Deliver caller audio
    W->>A: Stream caller audio to Sarvam
    A-->>W: Send the caller’s transcript turn
    W->>H: PATCH /api/bridge/calls with the fresh turn
    H->>DB: Record acceptance for the current offer
    A->>H: MCP resolve_callback with confirm, offer ID, and reason
    H->>DB: Verify acceptance and save confirmed callback on the call job
    H-->>A: Confirmation accepted
    A-->>C: Tell the caller the callback is confirmed

    C->>V: Hang up
    V->>L: End the phone leg
    L->>W: Signal caller disconnected
    W->>H: PUT /api/bridge/calls with outcome and transcript
    H->>DB: Seal completion and save the finished call
    H->>H: Check transcript for required notices and explicit opt-outs
    H->>DB: Save audit evidence and any opt-out
    opt Valid confirmed offer and no opt-out
        H->>DB: Queue one callback for the finished call
    end
    H-->>W: Accept completion
    S->>H: Open Finished calls, Compliance, or Callbacks
    H->>DB: Read stored outcome, evidence, and callback state
    H-->>S: Show the saved records
```

The tool request and the transcript arrive separately. Harbor waits briefly for the caller’s answer. If it still has no matching yes, the tool returns that confirmation is needed. If a completion response is lost, the worker resends the result for the same job. The API uses the sealed completion and the database prevents duplicate callback rows.

## 5. Place the scheduled follow-up

The callback timer asks the API to look for due rows. Harbor claims a row so two scheduler runs cannot both dispatch it, then reruns the pre-dial gate. If the number is now suppressed or policy blocks the call for another reason, Harbor records the reason and stops. If the gate allows it, the same worker dials a new phone call through LiveKit and Vobiz.

```mermaid
%%{init: {"sequence": {"actorMargin": 28, "width": 106, "wrap": true, "mirrorActors": false}}}%%
sequenceDiagram
    participant T as Lightsail callback timer
    participant H as Harbor on Vercel
    participant DB as Supabase Postgres
    participant W as Bridge on Lightsail
    participant L as LiveKit
    participant V as Vobiz
    actor C as Caller handset
    participant A as Sarvam Voice Agent

    T->>H: Authenticated POST /api/cron/callbacks
    H->>DB: Find and claim a due callback
    H->>DB: Run current calling-window, opt-out, and attempt checks
    alt Gate allows the callback
        H->>DB: Queue fresh bridge job with original phrase, reason, and language
        H->>DB: Mark callback sent and link the new attempt
        W->>H: Poll for work
        H->>DB: Claim the new job
        H-->>W: Return call settings and callback context
        W->>L: Join a new room and request phone dial
        L->>V: Dial over the SIP trunk
        V->>C: Ring the caller again
        C-->>V: Answer
        V-->>L: Phone leg connected
        L-->>W: Caller is connected
        W->>A: Start agent with callback context and follow-up opening
        A-->>W: Greet the caller and resume the bill conversation
        W-->>L: Send agent audio
        L-->>V: Carry audio to the phone leg
        V-->>C: Play the agent’s reply
    else Gate blocks the callback
        H->>DB: Mark callback blocked and save the reason
    end
```

**Sent** means Harbor submitted the callback job. The new call’s outcome tells you whether the caller answered.

## Interview questions

- **Why have a bridge?** Harbor needs to control who the caller hears, pause the agent during keypad capture, and keep the same phone leg open during hand-back. The worker can do that because it sits between the agent and the LiveKit room.
- **Why run the worker on Lightsail?** It keeps a long-lived audio connection open for the whole call. The same host runs the two systemd timers. Vercel serves requests for the console, tools, uploads, and scheduler endpoints. The worker and timers call those endpoints over HTTPS with separate credentials for the worker and each scheduled job.
- **What stays the same across hand-back?** The phone leg, the LiveKit room, and the Harbor call ID stay in place. The Sarvam session can change. Harbor uses the same call ID for the bill and callback tools.
- **What keeps sensitive inputs under control?** The browser starts with a room-scoped token and no permission to publish audio. The bridge handles keypad digits and reports a result. A signed, expiring upload link gives the caller access to that bill upload, and photos stay in private Storage.
- **How do you avoid a duplicate callback?** Harbor confirms only the current offer after an explicit caller answer, allows one queue row per finished call, and claims a due row before dispatch. The pre-dial gate runs again when the callback is due.
- **Where do agent setup and dial lists fit?** The supervisor links an existing Sarvam agent before this call. A dial-list import runs a pre-dial check per contact and shows who passed. The single live call in this guide starts with **Call now**. The [architecture diagram](../README.md#data-flow) also shows the direct Sarvam dial option.

To run the same scenario with a test handset, use the [agent-first demo](agent-first-demo.md#one-handset-call).

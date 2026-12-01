# Agent-first handset demo

Harbor owns the operations behind a single authenticated MCP integration at `/api/agent-tools`. Connect that endpoint once in the Sarvam workspace with a dedicated bearer credential. Bind the tools an agent needs to its draft and enable them in its conversation state before committing. Bind every `call_id` to the agent's string input `harbor_call_id`. The bridge supplies that value on every Sarvam session for the same phone call. It is never spoken or collected from the caller.

Set a phone-reachable HTTPS origin as `CANOPY_UPLOAD_PUBLIC_URL` when the console itself runs on localhost. Keep the console and worker private. The public bill page accepts a single JPG or PNG under 4 MB through a signed URL that expires after 15 minutes. Each fresh call gets its own link when the agent requests a photo. Upload only synthetic samples through a temporary demo tunnel.

The full local demo needs the dashboard, local Supabase, the bridge worker, and the document and callback schedulers. A quick tunnel's address lasts for the lifetime of its process. If it changes, update `CANOPY_UPLOAD_PUBLIC_URL`, restart the dashboard with the new value, and update the shared Sarvam integration's MCP URL. Keep the bearer token scoped to the agent-tools endpoint. The committed Sarvam agent version and the local database's selected version and calling policy are stored separately from the tunnel.

## Hosted demo

Use the stable Harbor HTTPS origin on Vercel for the console, upload links, and the shared Sarvam integration. On Lightsail, install the bridge release under `/opt/harbor/current` and its Python requirements in `/opt/harbor/venv`. The systemd units in `spikes/bridge` run the bridge and call the document and callback endpoints every 10 seconds. Use root-owned, mode-0600 environment files under `/etc/harbor`.

- `bridge-production.env` holds the worker settings listed in `spikes/bridge/.env.example` and points `CANOPY_PUBLIC_URL` at the production origin. Match `CANOPY_BRIDGE_SECRET` in Vercel. Set Vercel's `CANOPY_BRIDGE_CALLER_ID` to the number used by the Vobiz trunk.
- `scheduler-documents.env` and `scheduler-callbacks.env` set `CANOPY_PUBLIC_URL` and `HARBOR_CRON_SECRET` to the corresponding Vercel cron credential.
- Once the hosted release, settings, and agent version are verified, enable `harbor-outbound@production.service`, `harbor-scheduler@documents.timer`, and `harbor-scheduler@callbacks.timer`. If preview shares the production database, use preview only for no-dial checks. Enable the worker and timers for one environment.
- Keep the local Sarvam tool integration linked to the quick tunnel if you still use the local demo. For the hosted agent version, bind a separate workspace integration to the stable MCP URL.

## One handset call

1. Dial your own test number with **Call now** and open **Live calls**. Say “My electricity bill seems too high. Could you repeat the call notices, then help me review it?” Asking to repeat the disclosures makes them visible in Harbor's live transcript even when the voice SDK omits the initial greeting.
2. When asked whether you agree to continue, say yes and wait for the bridge prompt. Press **1** on the handset. The transcript should show keypad consent without exposing the digits.
3. Say you can send a photo of the bill. The agent requests the photo, and **Scan to upload** appears for this call. Scan the QR with your phone camera, open the page, upload the sample, and say “I uploaded it. What's my bill number, amount due, and due date?” Keep the printed values to yourself.
4. Check that the agent reads **TEST-1042**, **₹742.50**, and **20 December 2026**. Under **Bill details**, verify that the same fields are displayed with **Sarvam Document AI** as the source. The values are extracted from the upload and are absent from the agent instructions.
5. Ask “Can I speak to a supervisor?” In Harbor, open **View transcript** to follow the call with the dashboard speaker muted. Use the speaker button if you need to hear the call through Harbor. Click **Take over call**, tell the supervisor one new fact, then click **Hand back** and ask what the agent remembers. Takeover enables your microphone even with the dashboard speaker muted. Keep the same handset connection.
6. Ask “Can you call me tomorrow morning?” When the agent offers a date and time, say “Actually, tomorrow at 11 a.m. IST.” Say “Yes, that time works” after the agent reads back the revised time. Hang up after the agent confirms the callback. **Callbacks** should show one queued row for the revised slot after the call audit completes.
7. Open **Overview → Finished calls → View compliance evidence**. Check the pre-dial policy, the recorded consent, and the hand-back. The scheduled follow-up will go through a separate pre-dial check when it is due.

**Proof check.** The browser integration test exercises tool authentication, the phone upload link, consent, changing and cancelling an offer, completion replay, and a single scheduled dispatch without dialing. For real extraction, use a different synthetic bill as a second run and compare the three spoken fields with the photo. An extraction that cannot read a field should leave it unavailable.

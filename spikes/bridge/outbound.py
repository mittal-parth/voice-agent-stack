"""Place one outbound test call and relay audio to a published Sarvam agent."""

import argparse
import asyncio
import base64
from contextlib import suppress
import io
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re
from time import monotonic
from urllib.parse import quote, urlsplit
from uuid import uuid4
import wave

from dotenv import dotenv_values
import httpx
from livekit import api, rtc
from pydantic import SecretStr
from sarvam_conv_ai_sdk import AsyncSamvaadAgent, InteractionConfig, InteractionType
from sarvam_conv_ai_sdk.messages.types import AudioEncoding, Role, ServerMsgType, UserIdentifierType

from keypad import Keypad, watch_keypad
from supervision import FRAME_BYTES, RATE, Supervision, handoff_context, handoff_tone, now, speak


PHONE_IDENTITY = "test-phone"
KEYPAD_RECONNECT_WINDOW = 20
CALL_DURATION_SECONDS = 20 * 60
CALLBACK_FIELDS = (
    "callback_requested", "callback_phrase", "callback_slot", "callback_proposal", "callback_reason", "language",
)


def settings(worker=False):
    """Load the spike settings without exposing credentials or phone numbers."""
    spike = Path(__file__).resolve().parent
    root = spike.parents[1]
    values = {}
    for path in (root / ".env", root / ".env.local", spike / ".env"):
        values.update({name: value for name, value in dotenv_values(path).items() if value})
    values.update(os.environ)
    required = dotenv_values(spike / ".env.example").keys() - {
        "SARVAM_APP_VERSION", "SARVAM_MODEL_API_KEY", "CANOPY_BRIDGE_SECRET", "CANOPY_PUBLIC_URL",
        "CANOPY_PIN_PEPPER", "CANOPY_PIN_DIGESTS",
    }
    if worker:
        required = (required - {"SARVAM_APP_ID", "CIRCUIT_TEST_PHONE"}) | {"CANOPY_BRIDGE_SECRET", "CANOPY_PUBLIC_URL"}
    missing = sorted(name for name in required if not values.get(name))
    if missing:
        raise ValueError("Missing settings: " + ", ".join(missing))
    if not worker and not re.fullmatch(r"\+[1-9][0-9]{6,14}", values["CIRCUIT_TEST_PHONE"]):
        raise ValueError("CIRCUIT_TEST_PHONE must be in E.164 format.")
    if not values["SIP_OUTBOUND_TRUNK_ID"].startswith("ST_"):
        raise ValueError("SIP_OUTBOUND_TRUNK_ID must identify a stored LiveKit trunk.")
    version = values.get("SARVAM_APP_VERSION")
    if not worker and version and (not version.isdecimal() or int(version) < 1):
        raise ValueError("SARVAM_APP_VERSION must be a positive integer.")
    if worker:
        origin = urlsplit(values["CANOPY_PUBLIC_URL"])
        local = origin.scheme == "http" and origin.hostname in ("127.0.0.1", "localhost")
        if (origin.scheme != "https" and not local) or not origin.hostname or origin.username:
            raise ValueError("CANOPY_PUBLIC_URL must use HTTPS or loopback HTTP.")
    return values


def reply_pcm(message):
    """Read a mono PCM reply and normalize its sample rate for the room."""
    pcm = base64.b64decode(message.audio_base64)
    rate = int(message.sample_rate or RATE)
    if pcm.startswith(b"RIFF"):
        with wave.open(io.BytesIO(pcm)) as wav:
            if wav.getnchannels() != 1 or wav.getsampwidth() != 2:
                raise ValueError("Sarvam reply was not mono 16-bit PCM.")
            rate = wav.getframerate()
            pcm = wav.readframes(wav.getnframes())
    if pcm and rate != RATE:
        frame = rtc.AudioFrame(pcm, rate, 1, len(pcm) // 2)
        resampler = rtc.AudioResampler(rate, RATE, num_channels=1)
        pcm = b"".join(frame.data.tobytes() for frame in resampler.push(frame) + resampler.flush())
    return pcm


async def isolate_bridge_room(livekit, room_name):
    """Remove automatic agent dispatch before the test phone enters this private room."""
    for dispatch in await livekit.agent_dispatch.list_dispatch(room_name):
        if not dispatch.agent_name:
            await livekit.agent_dispatch.delete_dispatch(dispatch.id, room_name)
    while True:
        participants = await livekit.room.list_participants(api.ListParticipantsRequest(room=room_name))
        if not any(participant.kind == api.ParticipantInfo.AGENT for participant in participants.participants):
            return
        await asyncio.sleep(0.25)


async def read_callback_variables(config, app_id, interaction_ids, started_at):
    """Read the latest confirmed callback from the Sarvam sessions on this phone call."""
    scope = "/".join(quote(value, safe="") for value in (
        config["SARVAM_ORG_ID"], config["SARVAM_WORKSPACE_ID"], app_id,
    ))
    start = datetime.fromisoformat(started_at) - timedelta(minutes=1)
    pending = set(interaction_ids)
    confirmations = {}
    async with httpx.AsyncClient(
        base_url="https://apps.sarvam.ai", headers={"X-API-Key": config["SARVAM_API_KEY"]}, timeout=3,
    ) as analytics:
        # The SDK ends before analytics necessarily publishes the final variables.
        for delay in (0, 1, 2, 4, 8):
            await asyncio.sleep(delay)
            filters = [{"field": "interaction_id", "operator": "equals", "value": value}
                       for value in interaction_ids if value in pending]
            try:
                response = await analytics.get(f"/api/analytics/v1/{scope}/interactions", params={
                    "start_datetime": start.isoformat(), "end_datetime": datetime.now(timezone.utc).isoformat(),
                    "filter_conditions": json.dumps(filters), "limit": len(filters),
                })
                response.raise_for_status()
                items = response.json()["items"]
                for row in items:
                    identifier = row.get("interaction_id")
                    variables = row.get("agent_variables")
                    if identifier not in pending or not row.get("end_datetime") or not isinstance(variables, dict):
                        continue
                    pending.remove(identifier)
                    requested = variables.get("callback_requested")
                    if ((requested is True or requested == "true")
                            and all(isinstance(variables.get(key), str) and variables[key]
                                    for key in CALLBACK_FIELDS[1:])):
                        confirmations[identifier] = {key: variables[key] for key in CALLBACK_FIELDS}
                if not pending:
                    break
            except httpx.HTTPStatusError as error:
                if error.response.status_code not in (408, 429) and error.response.status_code < 500:
                    break
            except (httpx.RequestError, ValueError, KeyError, TypeError, AttributeError):
                continue
    if pending:
        print("Sarvam did not return final callback variables for every session before the call was saved.")
    return next((confirmations[value] for value in reversed(interaction_ids) if value in confirmations), {})


async def run_call(config, job=None, client=None):
    """Connect one phone participant to one Sarvam session and report media milestones."""
    room_name = "canopy-bridge-" + (job["id"] if job else uuid4().hex)
    request = job["request"] if job else None
    duration = (request or {}).get("durationSeconds", CALL_DURATION_SECONDS)
    keep_open = bool(request and request.get("takeover"))
    room = rtc.Room()
    source = rtc.AudioSource(RATE, 1, queue_size_ms=80)
    agent_track = rtc.LocalAudioTrack.create_audio_track("Sarvam", source)
    replies = asyncio.Queue(maxsize=64)
    phone_audio = asyncio.get_running_loop().create_future()
    finished = asyncio.Event()
    ready = asyncio.Event()
    generation = 0
    speech_ended_at = None
    caller_frames = reply_frames = interruptions = 0
    tasks = []
    stream = None
    room_connected = False
    started_at = None
    interaction_ids = []
    transcript = []
    outcome = "failed"
    stage = "LiveKit room connection"
    supervisor = None
    keypad = None
    keypad_enabled = bool(request and request.get("keypad"))
    keypad_resumed_at = None
    agent = None
    session = 0
    buffering_context = False
    context_heard = None
    accept_caller = False
    ordinary_playback = False
    sarvam_end = asyncio.Event()

    def clear_replies():
        """Invalidate pending SDK chunks and clear the LiveKit audio source."""
        nonlocal generation
        generation += 1
        while not replies.empty():
            replies.get_nowait()
            replies.task_done()
        source.clear_queue()

    def pause():
        """Stop forwarding caller audio and silence Sarvam before granting the mic."""
        nonlocal accept_caller, ordinary_playback, speech_ended_at, buffering_context, context_heard
        accept_caller = ordinary_playback = buffering_context = False
        context_heard = None
        speech_ended_at = None
        agent_track.mute()
        clear_replies()

    @room.on("track_subscribed")
    def track_subscribed(track, publication, participant):
        if (participant.identity == PHONE_IDENTITY and track.kind == rtc.TrackKind.KIND_AUDIO
                and not phone_audio.done()):
            phone_audio.set_result(track)
        elif supervisor and publication.source == rtc.TrackSource.SOURCE_MICROPHONE:
            supervisor.mic_subscribed(track, publication, participant.identity)

    @room.on("participant_disconnected")
    def participant_disconnected(participant):
        if participant.identity == PHONE_IDENTITY:
            finished.set()

    @room.on("disconnected")
    def disconnected(_reason):
        finished.set()

    async def on_audio(message):
        """Queue replies without blocking Sarvam's event receiver."""
        if not message.audio_base64 or not (ordinary_playback or context_heard and context_heard.is_set()):
            return
        if message.format != AudioEncoding.LINEAR16:
            raise ValueError("Sarvam returned an unsupported audio format.")
        pcm = reply_pcm(message)
        if pcm:
            with suppress(asyncio.QueueFull):
                replies.put_nowait((generation, pcm))

    async def on_event(event):
        """Apply Sarvam's conversation events to playback and timing."""
        nonlocal speech_ended_at, interruptions, keypad_resumed_at
        if event.type == ServerMsgType.INTERACTION_CONNECTED:
            if event.interaction_id and event.interaction_id not in interaction_ids:
                interaction_ids.append(event.interaction_id)
            ready.set()
            print("Sarvam voice session connected.")
        elif event.type == ServerMsgType.USER_SPEECH_END:
            speech_ended_at = monotonic()
        elif event.type == ServerMsgType.USER_SPEECH_START and ordinary_playback:
            keypad_resumed_at = None
        elif event.type == ServerMsgType.USER_INTERRUPT and ordinary_playback:
            started_at = monotonic()
            interruptions += 1
            clear_replies()
            print(f"Sarvam interruption; worker queue cleared in {(monotonic() - started_at) * 1000:.0f} ms.")
        elif event.type == ServerMsgType.INTERACTION_END:
            sarvam_end.set()

    async def on_transcript(turn):
        """Keep final SDK turns for Canopy's call audit."""
        if buffering_context and turn.role == Role.USER and turn.content.strip():
            context_heard.set()
            return
        if ordinary_playback or (buffering_context and context_heard.is_set()):
            if turn.role in (Role.BOT, Role.USER) and turn.content.strip():
                at = now()
                transcript.append({"role": "agent" if turn.role == Role.BOT else "user",
                                   "text": turn.content, "at": at})
                if client and turn.role == Role.USER and request.get("callbacks"):
                    endpoint = config["CANOPY_PUBLIC_URL"].rstrip("/") + "/api/bridge/calls"
                    try:
                        answer = await client.patch(endpoint, params={"id": job["id"]},
                                                    json={"text": turn.content[:1800], "at": at}, timeout=2)
                        answer.raise_for_status()
                    except httpx.HTTPError:
                        print("Could not deliver the caller turn for callback verification.")

    async def play_replies():
        """Publish short frames so playback can stop as soon as Sarvam asks."""
        nonlocal reply_frames, speech_ended_at
        while True:
            reply_generation, pcm = await replies.get()
            try:
                for offset in range(0, len(pcm), FRAME_BYTES):
                    if reply_generation != generation:
                        break
                    chunk = pcm[offset:offset + FRAME_BYTES]
                    await source.capture_frame(rtc.AudioFrame(chunk, RATE, 1, len(chunk) // 2))
                    reply_frames += 1
                    if reply_frames == 1:
                        print("First Sarvam audio frame published to LiveKit.")
                    if speech_ended_at is not None:
                        print(f"Sarvam end-of-speech event to worker playback: {(monotonic() - speech_ended_at) * 1000:.0f} ms.")
                        speech_ended_at = None
            finally:
                replies.task_done()

    async def relay_caller():
        """Forward continuous phone audio to Sarvam, including pauses."""
        nonlocal caller_frames
        async for event in stream:
            pcm = event.frame.data.tobytes()
            if supervisor and supervisor.floor == "supervisor":
                supervisor.capture("user", pcm)
            if not accept_caller or not agent or not agent.is_connected():
                continue
            await agent.send_audio(pcm)
            caller_frames += 1
            if caller_frames == 1:
                print("First caller audio frame sent to Sarvam.")

    async def start_agent(recap=False, reconnecting=False):
        """Open an SDK session without touching the SIP participant or room."""
        nonlocal agent, session, accept_caller, ordinary_playback, buffering_context, context_heard
        session += 1
        epoch = session
        previous = agent
        if previous is not None:
            await asyncio.wait_for(previous.stop(), 3)
        sarvam_end.clear()
        buffering_context = bool(recap)
        context_heard = asyncio.Event() if recap else None
        accept_caller = False
        ordinary_playback = not recap

        def current(callback):
            async def deliver(message):
                if epoch == session:
                    await callback(message)
            return deliver

        version = request["appVersion"] if request else config.get("SARVAM_APP_VERSION")
        overrides = {}
        variables = {}
        if job and (keypad_enabled or request.get("documents") or request.get("callbacks")):
            variables["harbor_call_id"] = job["id"]
        callback = request.get("callbackContext") if request else None
        if callback:
            variables.update(callback_phrase=callback["phrase"], callback_reason=callback["reason"],
                             language=callback["language"])
            overrides["initial_language_name"] = callback["initialLanguage"]
            if session == 1:
                overrides["initial_bot_message"] = callback["opening"]
        if keypad_enabled:
            variables.update({
                "bridge_keypad_call": job["id"],
                "bridge_pin_verified": bool(keypad and keypad.pin_verified),
                "bridge_consent_confirmed": bool(keypad and keypad.consented),
            })
        if variables:
            overrides["agent_variables"] = variables
        if reconnecting:
            overrides["initial_bot_message"] = (
                "मैं अभी भी लाइन पर हूँ। कृपया अपनी बात जारी रखें।" if keypad and keypad.language == "hi"
                else "I'm still here. Please go ahead."
            )
        agent = AsyncSamvaadAgent(
            api_key=SecretStr(config["SARVAM_API_KEY"]),
            config=InteractionConfig(
                org_id=config["SARVAM_ORG_ID"], workspace_id=config["SARVAM_WORKSPACE_ID"],
                app_id=request["sarvamAgentId"] if request else config["SARVAM_APP_ID"],
                version=int(version) if version else None,
                user_identifier=room_name, user_identifier_type=UserIdentifierType.CUSTOM,
                interaction_type=InteractionType.CALL, sample_rate=RATE,
                **overrides,
            ),
            audio_callback=current(on_audio), event_callback=current(on_event),
            transcript_callback=current(on_transcript) if job else None,
        )
        await asyncio.wait_for(agent.start(), 12)
        if not await agent.wait_for_connect(8):
            raise RuntimeError("Sarvam SDK did not connect.")
        accept_caller = not recap
        if supervisor:
            supervisor.agent_available = True

    async def watch_agent():
        """Recover one ended AI session, keeping supervised calls available for takeover."""
        recovered = False
        while not finished.is_set():
            if (accept_caller and agent and not (keypad and keypad.active) and
                    (sarvam_end.is_set() or not agent.is_connected())):
                after_keypad = keypad_resumed_at is not None and monotonic() - keypad_resumed_at < KEYPAD_RECONNECT_WINDOW
                with suppress(TimeoutError):
                    async with asyncio.timeout(2):
                        await replies.join()
                        await source.wait_for_playout()
                if not accept_caller or (keypad and keypad.active) or (supervisor and supervisor.floor != "agent"):
                    continue
                if finished.is_set():
                    return
                if not recovered and (after_keypad or keep_open):
                    recovered = True
                    if supervisor:
                        supervisor.floor = "returning"
                    pause()
                    agent_track.unmute()
                    print("Sarvam ended its session. Reconnecting on the same SIP call.")
                    try:
                        await start_agent(reconnecting=True)
                        continue
                    except Exception as error:
                        print(f"Could not reconnect Sarvam ({type(error).__name__}).")
                    finally:
                        if supervisor:
                            supervisor.floor = "agent"
                if keep_open and supervisor:
                    pause()
                    supervisor.agent_available = False
                    supervisor.event("agent_unavailable", "The agent disconnected. A supervisor can take over.")
                    continue
                finished.set()
                return
            await asyncio.sleep(0.25)

    async def hold():
        """Play a brief transition tone once the supervisor mic has been revoked."""
        agent_track.unmute()
        await replies.put((generation, handoff_tone()))

    async def keypad_prompt(text, language):
        """Play the bridge's prompt on the phone without sending it into the SDK."""
        pcm = await speak(models, text, language)
        if not pcm:
            raise RuntimeError("The keypad prompt is empty.")
        agent_track.unmute()
        await replies.put((generation, pcm))
        await replies.join()
        await source.wait_for_playout()

    def resume_keypad():
        """Restore ordinary agent audio when the keypad capture releases the floor."""
        nonlocal accept_caller, ordinary_playback, keypad_resumed_at
        clear_replies()
        if not finished.is_set():
            agent_track.unmute()
            accept_caller = ordinary_playback = not supervisor or supervisor.agent_available
            keypad_resumed_at = monotonic()

    async def resume(human, took_over):
        """Reconnect with a spoken recap when CALL mode cannot accept text history."""
        nonlocal accept_caller, ordinary_playback, buffering_context, context_heard
        agent_track.unmute()
        if not took_over and agent.is_connected() and not sarvam_end.is_set():
            accept_caller = ordinary_playback = True
            return None
        if human:
            try:
                context = await handoff_context(models, transcript, human)
                language = next((turn.get("language") for turn in reversed(human)
                                 if turn["role"] == "user" and turn.get("language")), None)
                pcm = await speak(models, context, language)
                if agent.is_connected() and not sarvam_end.is_set():
                    buffering_context = True
                    context_heard = asyncio.Event()
                    prelude = b""
                else:
                    await start_agent(recap=True)
                    # Let the new SDK session greet privately before sending the recap.
                    prelude = bytes(RATE * 2 * 4)
                pcm = prelude + pcm + bytes(RATE * 2)
                for offset in range(0, len(pcm), FRAME_BYTES):
                    await agent.send_audio(pcm[offset:offset + FRAME_BYTES])
                    await asyncio.sleep(.02)
                await asyncio.wait_for(context_heard.wait(), 3)
                buffering_context = False
                accept_caller = ordinary_playback = True
                context_heard = None
                return context
            except Exception as error:
                print(f"Could not send handoff context ({type(error).__name__}).")
                clear_replies()
        await start_agent()
        return None

    async with api.LiveKitAPI(
        config["LIVEKIT_URL"], config["LIVEKIT_API_KEY"], config["LIVEKIT_API_SECRET"],
    ) as livekit, httpx.AsyncClient(
        base_url="https://api.sarvam.ai",
        headers={"api-subscription-key": config.get("SARVAM_MODEL_API_KEY", "")},
        timeout=httpx.Timeout(7),
    ) as models:
        try:
            token = (api.AccessToken(config["LIVEKIT_API_KEY"], config["LIVEKIT_API_SECRET"])
                     .with_identity("canopy-bridge")
                     .with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt())
            await asyncio.wait_for(room.connect(config["LIVEKIT_URL"], token), 15)
            room_connected = True
            stage = "LiveKit room isolation"
            await asyncio.wait_for(isolate_bridge_room(livekit, room_name), 10)
            await room.local_participant.publish_track(agent_track)
            if request and datetime.now(timezone.utc) >= datetime.fromisoformat(request["dialBy"]):
                raise RuntimeError("The approved dial window expired during setup.")
            print("LiveKit room ready. Dialing the test phone now.")
            stage = "outbound SIP dial"
            await asyncio.wait_for(livekit.sip.create_sip_participant(api.CreateSIPParticipantRequest(
                sip_trunk_id=config["SIP_OUTBOUND_TRUNK_ID"],
                sip_call_to=request["phoneNumber"] if request else config["CIRCUIT_TEST_PHONE"],
                sip_number=request["callerId"] if request else "",
                room_name=room_name, participant_identity=PHONE_IDENTITY,
                wait_until_answered=True,
                ringing_timeout={"seconds": 30}, max_call_duration={"seconds": duration},
            )), 38)
            started_at = datetime.now(timezone.utc).isoformat()
            outcome = "connected"
            print("Vobiz call answered.")
            stage = "phone audio subscription"
            track = await asyncio.wait_for(phone_audio, 10)
            if finished.is_set():
                raise RuntimeError("The phone hung up before the agent could start.")
            # Keep the caller's first words while the SDK connects after pickup.
            stream = rtc.AudioStream.from_track(
                track=track, sample_rate=RATE, num_channels=1, frame_size_ms=20, capacity=100,
            )
            stage = "Sarvam SDK connection after answer"
            await start_agent()
            stage = "audio relay"
            tasks = [
                asyncio.create_task(play_replies()),
                asyncio.create_task(relay_caller()),
                asyncio.create_task(finished.wait()),
                asyncio.create_task(watch_agent()),
            ]
            if job:
                supervisor = Supervision(room, livekit, room_name,
                                          models if config.get("SARVAM_MODEL_API_KEY") else None,
                                          transcript, pause, hold, resume, finished, keep_open=keep_open)
                room.local_participant.register_rpc_method("canopy.supervise", supervisor.rpc)
                tasks.append(asyncio.create_task(supervisor.watch()))
                if keypad_enabled:
                    keypad = Keypad(
                        PHONE_IDENTITY, request["phoneNumber"], config, room.local_participant.publish_dtmf,
                        keypad_prompt, pause, resume_keypad,
                        lambda: (supervisor.floor == "agent" and not finished.is_set() and
                                 (keep_open or (agent.is_connected() and not sarvam_end.is_set()))),
                        transcript,
                    )
                    supervisor.keypad = keypad
                    room.on("sip_dtmf_received", keypad.received)
                    tasks.append(asyncio.create_task(watch_keypad(config, job["id"], keypad)))
                try:
                    # The SDK signals its WebSocket before it delivers the interaction ID for bill requests.
                    with suppress(TimeoutError):
                        await asyncio.wait_for(ready.wait(), 6)
                    await asyncio.wait_for(livekit.room.update_room_metadata(api.UpdateRoomMetadataRequest(
                        room=room_name, metadata="canopy-live:" + json.dumps({
                            "startedAt": started_at, "interactionId": interaction_ids[0] if interaction_ids else None,
                        }),
                    )), 3)
                except Exception as error:
                    print(f"Could not advertise this live call ({type(error).__name__}).")
            done, _ = await asyncio.wait(tasks, timeout=duration, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
            print(f"Call ended. Caller frames: {caller_frames}. Reply frames: {reply_frames}. Interruptions: {interruptions}.")
        except Exception as error:
            metadata = getattr(error, "metadata", None) or {}
            sip_status = metadata.get("sip_status_code", "")
            detail = f", SIP status {sip_status}" if str(sip_status).isdigit() else ""
            print(f"Stopped during {stage} ({type(error).__name__}{detail}).")
            if stage == "outbound SIP dial":
                if str(sip_status) in ("486", "600"):
                    outcome = "busy"
                elif str(sip_status) in ("408", "480"):
                    outcome = "no_answer"
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            if stream is not None:
                await stream.aclose()
            if supervisor:
                finished.set()
                await supervisor.close()
            if agent:
                await agent.stop()
            await room.disconnect()
            await source.aclose()
            if room_connected:
                try:
                    await livekit.room.delete_room(api.DeleteRoomRequest(room=room_name))
                except Exception as error:
                    print(f"Could not delete the temporary room ({type(error).__name__}).")

    if job:
        ended_at = datetime.now(timezone.utc).isoformat()
        variables = {}
        if request.get("callbacks") and interaction_ids and started_at:
            variables = await read_callback_variables(config, request["sarvamAgentId"], interaction_ids, started_at)
        return {
            "status": outcome, "start_datetime": started_at,
            "end_datetime": ended_at,
            "interaction_id": interaction_ids[0] if interaction_ids else None,
            "interaction_transcript": sorted(transcript, key=lambda turn: turn["at"]),
            "final_agent_variables": variables,
        }
    return bool(ready.is_set() and caller_frames and reply_frames)


async def serve_calls(config, once=False):
    """Poll for pre-approved jobs and retry completion delivery without redialing."""
    endpoint = config["CANOPY_PUBLIC_URL"].rstrip("/") + "/api/bridge/calls"
    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {config['CANOPY_BRIDGE_SECRET']}"}, timeout=10,
    ) as client:
        print("Waiting for Canopy Call now jobs.")
        while True:
            try:
                response = await client.post(endpoint)
                response.raise_for_status()
            except (httpx.TransportError, httpx.HTTPStatusError) as error:
                if isinstance(error, httpx.HTTPStatusError) and error.response.status_code in (401, 403, 404):
                    raise RuntimeError(f"Bridge job request rejected with HTTP {error.response.status_code}.") from None
                print("Canopy is unavailable. Retrying the job poll.")
                await asyncio.sleep(2)
                continue
            if response.status_code == 204:
                await asyncio.sleep(1)
                continue

            job = response.json()
            if datetime.now(timezone.utc) >= datetime.fromisoformat(job["request"]["dialBy"]):
                result = {"status": "failed", "end_datetime": datetime.now(timezone.utc).isoformat()}
            else:
                result = await run_call(config, job, client)
            while True:
                try:
                    completion = await client.put(endpoint, params={"id": job["id"]}, json=result)
                    completion.raise_for_status()
                    print(f"Call now completion accepted ({result['status']}).")
                    break
                except (httpx.TransportError, httpx.HTTPStatusError) as error:
                    if isinstance(error, httpx.HTTPStatusError) and error.response.status_code < 500 and error.response.status_code not in (409, 429):
                        raise RuntimeError(f"Call completion rejected with HTTP {error.response.status_code}.") from None
                    print("Call finished. Retrying the completion delivery.")
                    await asyncio.sleep(2)
            if once:
                return


def main():
    """Require an explicit dial flag before placing the real test call."""
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dial", action="store_true", help="Call the configured test phone once")
    mode.add_argument("--worker", action="store_true", help="Handle approved Canopy Call now jobs")
    parser.add_argument("--once", action="store_true", help="Exit after one Call now job")
    args = parser.parse_args()
    try:
        config = settings(worker=args.worker)
    except ValueError as error:
        parser.exit(2, f"{error}\n")
    if args.once and not args.worker:
        parser.error("--once requires --worker")
    if args.worker:
        asyncio.run(serve_calls(config, once=args.once))
        return 0
    if not args.dial:
        print("Bridge settings loaded. Pass --dial to place one test call.")
        return 0
    return 0 if asyncio.run(run_call(config)) else 1


if __name__ == "__main__":
    raise SystemExit(main())

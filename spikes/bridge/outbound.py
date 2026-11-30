"""Place one outbound test call and relay audio to a published Sarvam agent."""

import argparse
import asyncio
import base64
import io
import os
from datetime import datetime, timezone
from pathlib import Path
import re
from time import monotonic
from urllib.parse import urlsplit
from uuid import uuid4
import wave

from dotenv import dotenv_values
import httpx
from livekit import api, rtc
from pydantic import SecretStr
from sarvam_conv_ai_sdk import AsyncSamvaadAgent, InteractionConfig, InteractionType
from sarvam_conv_ai_sdk.messages.types import AudioEncoding, Role, ServerMsgType, UserIdentifierType


RATE = 16000
FRAME_BYTES = RATE * 2 // 50
PHONE_IDENTITY = "test-phone"


def settings(worker=False):
    """Load the spike settings without exposing credentials or phone numbers."""
    spike = Path(__file__).resolve().parent
    root = spike.parents[1]
    values = {}
    for path in (root / ".env", root / ".env.local", spike / ".env"):
        values.update({name: value for name, value in dotenv_values(path).items() if value})
    values.update(os.environ)
    required = dotenv_values(spike / ".env.example").keys() - {"SARVAM_APP_VERSION", "CANOPY_BRIDGE_SECRET", "CANOPY_PUBLIC_URL"}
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


async def run_call(config, job=None):
    """Connect one phone participant to one Sarvam session and report media milestones."""
    room_name = "canopy-bridge-" + (job["id"] if job else uuid4().hex)
    request = job["request"] if job else None
    room = rtc.Room()
    source = rtc.AudioSource(RATE, 1, queue_size_ms=80)
    replies = asyncio.Queue(maxsize=32)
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
    interaction_id = None
    transcript = []
    outcome = "failed"
    stage = "LiveKit room connection"

    @room.on("track_subscribed")
    def track_subscribed(track, _publication, participant):
        if (participant.identity == PHONE_IDENTITY and track.kind == rtc.TrackKind.KIND_AUDIO
                and not phone_audio.done()):
            phone_audio.set_result(track)

    @room.on("participant_disconnected")
    def participant_disconnected(participant):
        if participant.identity == PHONE_IDENTITY:
            finished.set()

    @room.on("disconnected")
    def disconnected(_reason):
        finished.set()

    async def on_audio(message):
        """Queue replies without blocking Sarvam's event receiver."""
        if not message.audio_base64:
            return
        if message.format != AudioEncoding.LINEAR16:
            raise ValueError("Sarvam returned an unsupported audio format.")
        pcm = reply_pcm(message)
        if pcm:
            replies.put_nowait((generation, pcm))

    async def on_event(event):
        """Apply Sarvam's conversation events to playback and timing."""
        nonlocal generation, speech_ended_at, interruptions, interaction_id
        if event.type == ServerMsgType.INTERACTION_CONNECTED:
            interaction_id = event.interaction_id
            ready.set()
            print("Sarvam voice session connected.")
        elif event.type == ServerMsgType.USER_SPEECH_END:
            speech_ended_at = monotonic()
        elif event.type == ServerMsgType.USER_INTERRUPT:
            started_at = monotonic()
            generation += 1
            interruptions += 1
            while not replies.empty():
                replies.get_nowait()
            source.clear_queue()
            print(f"Sarvam interruption; worker queue cleared in {(monotonic() - started_at) * 1000:.0f} ms.")
        elif event.type == ServerMsgType.INTERACTION_END:
            finished.set()

    async def on_transcript(turn):
        """Keep final SDK turns for Canopy's call audit."""
        if turn.role in (Role.BOT, Role.USER) and turn.content.strip():
            transcript.append({"role": "agent" if turn.role == Role.BOT else "user", "text": turn.content})

    async def play_replies():
        """Publish short frames so playback can stop as soon as Sarvam asks."""
        nonlocal reply_frames, speech_ended_at
        while True:
            reply_generation, pcm = await replies.get()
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

    async def relay_caller():
        """Forward continuous phone audio to Sarvam, including pauses."""
        nonlocal caller_frames
        async for event in stream:
            await agent.send_audio(event.frame.data.tobytes())
            caller_frames += 1
            if caller_frames == 1:
                print("First caller audio frame sent to Sarvam.")

    version = request["appVersion"] if request else config.get("SARVAM_APP_VERSION")
    agent = AsyncSamvaadAgent(
        api_key=SecretStr(config["SARVAM_API_KEY"]),
        config=InteractionConfig(
            org_id=config["SARVAM_ORG_ID"], workspace_id=config["SARVAM_WORKSPACE_ID"],
            app_id=request["sarvamAgentId"] if request else config["SARVAM_APP_ID"],
            version=int(version) if version else None,
            user_identifier=room_name, user_identifier_type=UserIdentifierType.CUSTOM,
            interaction_type=InteractionType.CALL, sample_rate=RATE,
        ),
        audio_callback=on_audio, event_callback=on_event,
        transcript_callback=on_transcript if job else None,
    )
    async with api.LiveKitAPI(
        config["LIVEKIT_URL"], config["LIVEKIT_API_KEY"], config["LIVEKIT_API_SECRET"],
    ) as livekit:
        try:
            token = (api.AccessToken(config["LIVEKIT_API_KEY"], config["LIVEKIT_API_SECRET"])
                     .with_identity("canopy-bridge")
                     .with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt())
            await asyncio.wait_for(room.connect(config["LIVEKIT_URL"], token), 15)
            room_connected = True
            stage = "LiveKit room isolation"
            await asyncio.wait_for(isolate_bridge_room(livekit, room_name), 10)
            await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("Sarvam", source))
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
                ringing_timeout={"seconds": 30}, max_call_duration={"seconds": 90},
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
            await asyncio.wait_for(agent.start(), 12)
            if not await agent.wait_for_connect(8):
                raise RuntimeError("Sarvam SDK did not connect.")
            stage = "audio relay"
            tasks = [
                asyncio.create_task(play_replies()),
                asyncio.create_task(relay_caller()),
                asyncio.create_task(finished.wait()),
                asyncio.create_task(agent.wait_for_disconnect()),
            ]
            done, _ = await asyncio.wait(tasks, timeout=90, return_when=asyncio.FIRST_COMPLETED)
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
            await agent.stop()
            await room.disconnect()
            await source.aclose()
            if room_connected:
                try:
                    await livekit.room.delete_room(api.DeleteRoomRequest(room=room_name))
                except Exception as error:
                    print(f"Could not delete the temporary room ({type(error).__name__}).")

    if job:
        return {
            "status": outcome, "start_datetime": started_at,
            "end_datetime": datetime.now(timezone.utc).isoformat(),
            "interaction_id": interaction_id, "interaction_transcript": transcript,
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
                result = await run_call(config, job)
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

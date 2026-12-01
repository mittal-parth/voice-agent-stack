"""Exercise secure keypad capture, consent evidence, and menu signaling."""

import asyncio
import json
from datetime import datetime, timedelta, timezone
import hmac
import json
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

import outbound
from keypad import KEYS, Keypad
from supervision import FRAME_BYTES


class KeypadTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.phone = "+12025550123"
        self.pin = "0429"
        pepper = "test-only-pepper" * 3
        digest = hmac.digest(pepper.encode(), f"{self.phone}:{self.pin}".encode(), "sha256").hex()
        self.config = {"CANOPY_PIN_PEPPER": pepper, "CANOPY_PIN_DIGESTS": json.dumps({self.phone: digest})}
        self.transcript = []
        self.publish = AsyncMock()
        self.prompt = AsyncMock()
        self.pause = Mock()
        self.resume = Mock()
        self.available = Mock(return_value=True)
        self.keypad = Keypad("test-phone", self.phone, self.config, self.publish, self.prompt,
                             self.pause, self.resume, self.available, self.transcript)

    def command(self, tool, **fields):
        """Create the same short-lived command the worker receives from Canopy."""
        return {"tool": tool, "language": "en", "deadline": (
            datetime.now(timezone.utc) + timedelta(seconds=2)).isoformat(), **fields}

    def send(self, keys, identity="test-phone"):
        """Deliver controlled SIP events with matching digit and RFC event code."""
        for key in keys:
            self.keypad.received(SimpleNamespace(
                participant=SimpleNamespace(identity=identity), code=KEYS.index(key), digit=key,
            ))

    async def test_pin_is_local_one_attempt_and_requires_the_phone(self):
        blocked_prompt = asyncio.Event()

        async def play_prompt(*_):
            self.send(self.pin)
            await blocked_prompt.wait()

        self.prompt.side_effect = play_prompt
        with patch("keypad.MEDIA_DRAIN_SECONDS", 0), self.assertNoLogs():
            result = asyncio.create_task(self.keypad.execute(self.command("check_pin")))
            await asyncio.sleep(0)
            self.pause.assert_called_once()
            self.assertFalse(await self.keypad.execute(self.command("press_key", key="1")))
            blocked_prompt.set()
            await asyncio.sleep(0)
            self.send(self.pin, "canopy-supervisor-test")
            self.assertFalse(result.done())
            self.send(self.pin)
            self.assertIs(await result, True)
            self.assertIs(await self.keypad.execute(self.command("check_pin")), False)
        self.assertEqual(self.transcript, [])
        self.assertEqual(self.keypad._digits, b"")
        self.assertFalse(self.keypad.active)
        self.resume.assert_called_once()
        self.publish.assert_not_awaited()
        self.assertNotIn(self.pin, repr(self.prompt.await_args))

    async def test_incorrect_pin_and_timeout_restore_the_agent(self):
        with patch("keypad.MEDIA_DRAIN_SECONDS", 0), patch("keypad.CAPTURE_SECONDS", .03):
            result = asyncio.create_task(self.keypad.execute(self.command("check_pin")))
            await asyncio.sleep(0)
            self.send("2222")
            self.assertIs(await result, False)
            self.assertIs(await self.keypad.execute(self.command("request_keypad_consent")), False)
        self.assertEqual(self.resume.call_count, 2)
        self.assertEqual(self.transcript, [])
        self.assertEqual(self.keypad._digits, b"")

    async def test_cancellation_wipes_partial_pin_and_restores_media(self):
        with patch("keypad.MEDIA_DRAIN_SECONDS", 0):
            result = asyncio.create_task(self.keypad.execute(self.command("check_pin")))
            await asyncio.sleep(0)
            self.send(self.pin[:2])
            result.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await result
        self.assertEqual(self.keypad._digits, b"")
        self.assertEqual(self.transcript, [])
        self.assertFalse(self.keypad.active)
        self.resume.assert_called_once()

    async def test_consent_requires_one_after_the_prompt_and_records_once(self):
        with patch("keypad.MEDIA_DRAIN_SECONDS", 0):
            denied = asyncio.create_task(self.keypad.execute(self.command("request_keypad_consent")))
            await asyncio.sleep(0)
            self.send("2")
            self.assertIs(await denied, False)
            self.assertEqual(self.transcript, [])
            allowed = asyncio.create_task(self.keypad.execute(self.command("request_keypad_consent")))
            await asyncio.sleep(0)
            self.send("1", "other-participant")
            self.send("1")
            self.assertIs(await allowed, True)
            self.assertIs(await self.keypad.execute(self.command("request_keypad_consent")), True)
        self.assertEqual(len(self.transcript), 1)
        turn = self.transcript[0]
        self.assertEqual(turn["event"], "keypad_consent")
        self.assertLessEqual(turn["prompted_at"], turn["at"])
        self.assertEqual(set(turn), {"role", "event", "text", "prompted_at", "at"})

    async def test_menu_key_uses_livekit_and_requires_agent_floor(self):
        self.assertTrue(await self.keypad.execute(self.command("press_key", key="#")))
        self.publish.assert_awaited_once_with(code=11, digit="#")
        self.assertFalse(await self.keypad.execute(self.command("press_key", key="12")))
        self.available.return_value = False
        self.assertFalse(await self.keypad.execute(self.command("press_key", key="1")))
        self.publish.assert_awaited_once()
        self.pause.assert_not_called()

    async def test_worker_drops_caller_media_and_sdk_transcripts_during_pin_capture(self):
        await self.simulate_worker_keypad()

    async def test_supervised_call_survives_agent_ending_before_and_after_keypad(self):
        await self.simulate_worker_keypad(end_before_keypad=True)

    async def simulate_worker_keypad(self, end_before_keypad=False):
        """Exercise the real worker across keypad capture and one provider reconnect."""
        events = {}
        pcm = asyncio.Queue()
        playout = asyncio.Event()
        reconnected = asyncio.Event()
        track = SimpleNamespace(kind=outbound.rtc.TrackKind.KIND_AUDIO, mute=Mock(), unmute=Mock())
        caller = SimpleNamespace(identity=outbound.PHONE_IDENTITY)
        source = SimpleNamespace(
            capture_frame=AsyncMock(), clear_queue=Mock(), wait_for_playout=AsyncMock(side_effect=playout.set),
            aclose=AsyncMock(),
        )
        agent = SimpleNamespace(start=AsyncMock(), stop=AsyncMock(), wait_for_connect=AsyncMock(return_value=True),
                                is_connected=Mock(return_value=True), send_audio=AsyncMock())
        local = SimpleNamespace(publish_track=AsyncMock(), register_rpc_method=Mock(), publish_dtmf=AsyncMock())
        room = SimpleNamespace(
            local_participant=local, remote_participants={}, connect=AsyncMock(), disconnect=AsyncMock(),
        )

        def on(name, callback=None):
            """Register the same room event handlers as LiveKit."""
            return events.setdefault(name, callback) if callback else lambda handler: events.setdefault(name, handler)

        async def caller_stream(**_):
            """Deliver marked PCM frames to the real bridge relay."""
            while True:
                yield SimpleNamespace(frame=SimpleNamespace(data=memoryview(await pcm.get())))

        async def dial(_):
            """Announce the original caller's audio track on pickup."""
            events["track_subscribed"](track, None, caller)

        sdk_callbacks = {}
        session_configs = []

        async def start_session():
            """Give each SDK session its own provider interaction ID."""
            await sdk_callbacks["event_callback"](SimpleNamespace(
                type=outbound.ServerMsgType.INTERACTION_CONNECTED,
                interaction_id=f"test/session-{agent.start.await_count}",
            ))

        agent.start.side_effect = start_session

        def connect_agent(**callbacks):
            """Expose the actual worker callbacks while faking the Sarvam connection."""
            if sdk_callbacks:
                agent.is_connected.return_value = True
                reconnected.set()
            sdk_callbacks.update(callbacks)
            session_configs.append(callbacks["config"])
            return agent

        observed = []

        async def run_keypad(_config, _id, keypad):
            """Send marked caller audio and turns before, during, and after capture."""
            try:
                pcm.put_nowait(b"before")
                await asyncio.sleep(0)
                if end_before_keypad:
                    await sdk_callbacks["event_callback"](SimpleNamespace(type=outbound.ServerMsgType.INTERACTION_END))
                    await asyncio.wait_for(reconnected.wait(), 1)
                    while agent.wait_for_connect.await_count < 2 or not keypad.available():
                        await asyncio.sleep(0)
                    playout.clear()
                command = asyncio.create_task(keypad.execute(self.command("check_pin")))
                await playout.wait()
                pcm.put_nowait(b"private keypad audio")
                await asyncio.sleep(0)
                await sdk_callbacks["transcript_callback"](SimpleNamespace(role=outbound.Role.USER, content=self.pin))
                for digit in self.pin:
                    events["sip_dtmf_received"](SimpleNamespace(participant=caller, code=KEYS.index(digit), digit=digit))
                observed.append(await command)
                if not end_before_keypad:
                    agent.is_connected.return_value = False
                    await asyncio.wait_for(reconnected.wait(), 1)
                    while agent.wait_for_connect.await_count < 2:
                        await asyncio.sleep(0)
                pcm.put_nowait(b"after")
                await asyncio.sleep(0)
                await sdk_callbacks["transcript_callback"](SimpleNamespace(role=outbound.Role.USER, content="After capture"))
                if end_before_keypad:
                    await sdk_callbacks["event_callback"](SimpleNamespace(type=outbound.ServerMsgType.INTERACTION_END))
                    supervisor = local.register_rpc_method.call_args.args[1].__self__
                    while supervisor.agent_available:
                        self.assertFalse(supervisor.finished.is_set())
                        await asyncio.sleep(0.01)
                    self.assertFalse(supervisor.finished.is_set())
                    room.disconnect.assert_not_awaited()
                    self.assertTrue(keypad.available())
            finally:
                events["participant_disconnected"](caller)

        room.on = on
        sip_dial = AsyncMock(side_effect=dial)
        livekit = AsyncMock()
        livekit.__aenter__.return_value = SimpleNamespace(
            sip=SimpleNamespace(create_sip_participant=sip_dial),
            room=SimpleNamespace(update_room_metadata=AsyncMock(), delete_room=AsyncMock()),
        )
        config = {**self.config, "LIVEKIT_URL": "wss://example.test", "LIVEKIT_API_KEY": "test",
                  "LIVEKIT_API_SECRET": "test-only-key-material-for-a-fake-room", "SIP_OUTBOUND_TRUNK_ID": "ST_test",
                  "SARVAM_ORG_ID": "org", "SARVAM_WORKSPACE_ID": "workspace", "SARVAM_API_KEY": "dummy"}
        job = {"id": "test", "request": {"keypad": True, "callbacks": True, "takeover": end_before_keypad,
                                        "phoneNumber": self.phone, "callerId": self.phone,
                                        "sarvamAgentId": "agent", "appVersion": 2,
                                        "callbackContext": {
                                            "phrase": "yesterday morning", "reason": "Discuss the prior request",
                                            "language": "en", "initialLanguage": "English",
                                            "opening": "I'm calling back as agreed.",
                                        },
                                        "dialBy": (datetime.now(timezone.utc) + timedelta(seconds=5)).isoformat()}}
        callback = {
            "callback_requested": True, "callback_phrase": "tomorrow morning", "callback_slot": "2026-12-02T04:30:00Z",
            "callback_proposal": "a" * 64, "callback_reason": "Review the bill", "language": "en",
        }
        analytics_requests = []

        def analytics(request):
            """Return a confirmed callback followed by a session with no new confirmation."""
            analytics_requests.append(request)
            if len(analytics_requests) == 1:
                return outbound.httpx.Response(200, json={"items": [
                    {"interaction_id": "test/session-2", "agent_variables": {}},
                ]})
            return outbound.httpx.Response(200, json={"items": [
                {"interaction_id": "test/session-2", "end_datetime": "ended", "agent_variables": {"callback_requested": False}},
                {"interaction_id": "test/session-1", "end_datetime": "ended", "agent_variables": {**callback, "unrelated": "private"}},
                {"interaction_id": "unrelated-session", "end_datetime": "ended", "agent_variables": callback},
            ]})

        client = outbound.httpx.AsyncClient
        with (
            patch("outbound.api.LiveKitAPI", return_value=livekit),
            patch("outbound.rtc.Room", return_value=room),
            patch("outbound.rtc.AudioSource", return_value=source),
            patch("outbound.rtc.LocalAudioTrack.create_audio_track", return_value=track),
            patch("outbound.rtc.AudioStream.from_track", side_effect=caller_stream),
            patch("outbound.isolate_bridge_room", new_callable=AsyncMock),
            patch("outbound.AsyncSamvaadAgent", side_effect=connect_agent),
            patch("outbound.speak", new=AsyncMock(return_value=bytes(FRAME_BYTES))),
            patch("outbound.watch_keypad", side_effect=run_keypad),
            patch("keypad.MEDIA_DRAIN_SECONDS", 0),
            patch("outbound.httpx.AsyncClient", side_effect=lambda **options: client(
                **options, transport=outbound.httpx.MockTransport(analytics),
            )),
        ):
            result = await asyncio.wait_for(outbound.run_call(config, job), 5)
        self.assertEqual(observed, [True])
        self.assertEqual(agent.start.await_count, 2)
        sip_dial.assert_awaited_once()
        self.assertEqual(sip_dial.await_args.args[0].max_call_duration.seconds, 20 * 60)
        self.assertEqual(session_configs[0].initial_bot_message, "I'm calling back as agreed.")
        self.assertEqual(session_configs[1].agent_variables["callback_reason"], "Discuss the prior request")
        self.assertNotEqual(session_configs[1].initial_bot_message, session_configs[0].initial_bot_message)
        self.assertEqual(sdk_callbacks["config"].agent_variables["bridge_pin_verified"], not end_before_keypad)
        self.assertNotIn(self.pin, repr(sdk_callbacks["config"].agent_variables))
        self.assertEqual([args.args[0] for args in agent.send_audio.await_args_list], [b"before", b"after"])
        self.assertEqual([row["text"] for row in result["interaction_transcript"] if row["role"] == "user"], ["After capture"])
        self.assertEqual(
            any(row.get("event") == "agent_unavailable" for row in result["interaction_transcript"]), end_before_keypad,
        )
        self.assertEqual(result.get("final_agent_variables"), callback)
        self.assertEqual(result["interaction_id"], "test/session-1")
        self.assertEqual(len(analytics_requests), 2)
        filters = json.loads(analytics_requests[0].url.params["filter_conditions"])
        self.assertEqual([item["value"] for item in filters], ["test/session-1", "test/session-2"])

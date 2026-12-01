"""Verify exclusive floor ownership and recovery without dialing a phone."""

import asyncio
import json
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from livekit import api, rtc

from supervision import FRAME_BYTES, RATE, Supervision, handoff_tone


class SupervisionTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.owner = "canopy-supervisor-a"
        self.other = "canopy-supervisor-b"
        self.publication = SimpleNamespace(sid="mic", muted=False)
        self.participants = {
            self.owner: SimpleNamespace(track_publications={"mic": self.publication}),
            self.other: SimpleNamespace(track_publications={}),
            "test-phone": SimpleNamespace(track_publications={}),
        }
        self.room = SimpleNamespace(remote_participants=self.participants)
        self.service = SimpleNamespace(update_participant=AsyncMock(), remove_participant=AsyncMock())
        self.transcript = []
        self.pause = Mock()
        self.resume = AsyncMock(return_value="Caller has blue headphones.")
        self.finished = asyncio.Event()
        self.supervisor = Supervision(
            self.room, SimpleNamespace(room=self.service), "call", object(),
            self.transcript, self.pause, AsyncMock(), self.resume, self.finished,
        )
        self.supervisor.capture_mic = AsyncMock()

    async def rpc(self, command, identity=None, cursor=0):
        return json.loads(await self.supervisor.rpc(SimpleNamespace(
            caller_identity=identity or self.owner, payload=json.dumps({"command": command, "cursor": cursor}),
        )))

    async def test_listen_takeover_and_hand_back_preserve_context(self):
        self.assertEqual((await self.rpc("status"))["floor"], "agent")
        self.pause.assert_not_called()
        self.service.update_participant.assert_not_awaited()
        with self.assertRaises(rtc.RpcError):
            await self.rpc("takeover", "test-phone")
        self.assertEqual((await self.rpc("takeover"))["floor"], "connecting_mic")
        self.pause.assert_called_once()
        grant = self.service.update_participant.await_args.args[0]
        self.assertTrue(grant.permission.can_publish)
        self.assertEqual(list(grant.permission.can_publish_sources), [api.TrackSource.MICROPHONE])
        with self.assertRaises(rtc.RpcError):
            await self.rpc("takeover", self.other)
        self.supervisor.mic_subscribed(object(), self.publication, self.owner)
        self.assertEqual((await self.rpc("status"))["floor"], "supervisor")
        with self.assertRaises(rtc.RpcError):
            await self.rpc("hand_back", self.other)

        with patch("supervision.transcribe", new=AsyncMock(return_value=("I have blue headphones.", "en-IN"))):
            self.supervisor.capture("user", b"\x00\x10" * (FRAME_BYTES // 2))
            self.assertEqual((await self.rpc("hand_back"))["floor"], "returning")
            await self.supervisor.return_task

        self.assertFalse(self.service.update_participant.await_args.args[0].permission.can_publish)
        self.resume.assert_awaited_once()
        captured, took_over = self.resume.await_args.args
        self.assertTrue(took_over)
        self.assertEqual(captured[0]["text"], "I have blue headphones.")
        resumed = await self.rpc("status", cursor=1)
        self.assertEqual(resumed["floor"], "agent")
        self.assertIsNone(resumed["owner"])
        self.assertEqual(resumed["turns"][-1]["context"], "Caller has blue headphones.")
        self.assertEqual([row["event"] for row in self.transcript if row["role"] == "handoff"],
                         ["takeover", "hand_back_requested", "hand_back"])

    async def test_missing_mic_returns_without_a_human_segment(self):
        await self.rpc("takeover")
        self.supervisor.deadline = 0
        watch = asyncio.create_task(self.supervisor.watch())
        await asyncio.sleep(0)
        await self.supervisor.return_task
        self.finished.set()
        await watch
        self.resume.assert_awaited_once_with([], False)
        self.assertEqual(self.supervisor.floor, "agent")
        self.assertEqual(self.transcript[0]["event"], "handoff_failed")

    async def test_listening_stays_available_while_keypad_owns_the_floor(self):
        self.supervisor.keypad = SimpleNamespace(active=True)
        self.assertEqual((await self.rpc("status"))["floor"], "agent")
        with self.assertRaises(rtc.RpcError):
            await self.rpc("takeover")
        self.service.update_participant.assert_not_awaited()
        self.supervisor.keypad.active = False
        self.assertEqual((await self.rpc("takeover"))["floor"], "connecting_mic")

    async def test_disconnect_returns_the_call(self):
        await self.rpc("takeover")
        self.supervisor.mic_subscribed(object(), self.publication, self.owner)
        del self.participants[self.owner]
        watch = asyncio.create_task(self.supervisor.watch())
        await asyncio.sleep(0)
        await self.supervisor.return_task
        self.finished.set()
        await watch
        self.resume.assert_awaited_once_with([], True)
        self.assertEqual(self.supervisor.floor, "agent")
        self.assertIn("disconnected", self.transcript[1]["text"])

    async def test_expired_lease_recovers_even_if_livekit_still_lists_the_mic(self):
        await self.rpc("takeover")
        self.supervisor.mic_subscribed(object(), self.publication, self.owner)
        self.supervisor.deadline = 0
        await self.rpc("status", self.other)
        self.assertEqual(self.supervisor.deadline, 0)
        watch = asyncio.create_task(self.supervisor.watch())
        await asyncio.sleep(0)
        await self.supervisor.return_task
        self.finished.set()
        await watch
        self.assertFalse(self.service.update_participant.await_args.args[0].permission.can_publish)
        self.resume.assert_awaited_once_with([], True)

    async def test_mic_grant_failure_restores_agent(self):
        self.service.update_participant.side_effect = [RuntimeError("grant failed"), None]
        with self.assertRaises(rtc.RpcError):
            await self.rpc("takeover")
        await self.supervisor.return_task
        self.resume.assert_awaited_once_with([], False)
        self.assertEqual(self.supervisor.floor, "agent")


    def test_handoff_tone_is_short_and_fades_at_both_ends(self):
        pcm = memoryview(handoff_tone()).cast("h")
        self.assertEqual(len(pcm), RATE * 240 // 1000)
        self.assertEqual((pcm[0], pcm[-1]), (0, 0))
        self.assertGreater(max(pcm), 0)
        self.assertLessEqual(max(pcm), 1100)

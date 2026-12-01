"""Run private keypad prompts and return only tool outcomes to Canopy."""

import asyncio
from datetime import datetime, timezone
import hashlib
import hmac
import json
import re

import httpx

from supervision import now


KEYS = "0123456789*#"
PIN_LENGTH = 4
CAPTURE_SECONDS = 12
MEDIA_DRAIN_SECONDS = .45
PROMPTS = {
    "check_pin": {
        "en": "Please do not say your PIN aloud. After this message, enter your four digit PIN using your phone keypad.",
        "hi": "कृपया अपना पिन बोलें नहीं। इस संदेश के बाद, अपना चार अंकों का पिन फ़ोन के कीपैड से डालें।",
    },
    "request_keypad_consent": {
        "en": "To agree to continue this call, press one after this message. Otherwise, do not press a key.",
        "hi": "अगर आप इस कॉल को जारी रखने के लिए सहमत हैं, तो इस संदेश के बाद एक दबाएँ। वरना कोई बटन न दबाएँ।",
    },
}


def pin_credentials(config, phone):
    """Read the verifier for this call's already approved contact."""
    pepper = config.get("CANOPY_PIN_PEPPER", "")
    if len(pepper.encode()) < 32:
        return None
    try:
        digests = json.loads(config.get("CANOPY_PIN_DIGESTS", "{}"))
    except ValueError:
        return None
    if not isinstance(digests, dict):
        return None
    digest = digests.get(phone)
    if not isinstance(digest, str) or not re.fullmatch("[a-f0-9]{64}", digest):
        return None
    return pepper.encode(), bytes.fromhex(digest)


class Keypad:
    """Keep caller key events local to one active, exclusive capture."""

    def __init__(self, phone_identity, phone, config, publish, prompt, pause, resume, available, transcript):
        self.phone_identity = phone_identity
        self.phone = phone
        self.credentials = pin_credentials(config, phone)
        self.publish = publish
        self.prompt = prompt
        self.pause = pause
        self.resume = resume
        self.available = available
        self.transcript = transcript
        self.active = False
        self.pin_attempted = False
        self.pin_verified = False
        self.consented = False
        self.language = "en"
        self._result = None
        self._prompted_at = None
        self._digits = bytearray()

    def received(self, event):
        """Accept signaling from the original SIP participant during the prompt window."""
        result = self._result
        if result is None or result.done() or getattr(event.participant, "identity", None) != self.phone_identity:
            return
        key = event.digit
        if len(key) != 1 or key not in KEYS or KEYS.index(key) != event.code:
            return
        if self._prompted_at is not None:
            if key == "1":
                self.transcript.append({
                    "role": "keypad", "event": "keypad_consent", "text": "Caller agreed to continue via keypad",
                    "prompted_at": self._prompted_at, "at": now(),
                })
                self.consented = True
            result.set_result(self.consented)
        elif key in "0123456789":
            self._digits.append(ord(key))
            if len(self._digits) == PIN_LENGTH:
                pepper, expected = self.credentials
                verifier = hmac.new(pepper, self.phone.encode() + b":", hashlib.sha256)
                verifier.update(self._digits)
                self.pin_verified = hmac.compare_digest(verifier.digest(), expected)
                result.set_result(self.pin_verified)
                self._erase()
        else:
            result.set_result(False)
            self._erase()

    def _erase(self):
        """Overwrite and release accumulated PIN bytes."""
        self._digits[:] = bytes(len(self._digits))
        self._digits.clear()

    async def execute(self, command):
        """Run a bounded keypad action and restore caller media before returning."""
        if self.active or not self.available():
            return False
        remaining = (datetime.fromisoformat(command["deadline"]) - datetime.now(timezone.utc)).total_seconds()
        tool = command["tool"]
        if remaining <= MEDIA_DRAIN_SECONDS:
            return False
        self.active = True
        paused = False
        try:
            async with asyncio.timeout(remaining - MEDIA_DRAIN_SECONDS):
                if tool == "press_key":
                    key = command["key"]
                    if len(key) != 1 or key not in KEYS:
                        return False
                    await self.publish(code=KEYS.index(key), digit=key)
                    return True
                if tool == "check_pin":
                    if not self.credentials or self.pin_attempted:
                        return False
                    self.pin_attempted = True
                elif tool == "request_keypad_consent":
                    if self.consented:
                        return True
                else:
                    return False

                self.pause()
                paused = True
                self.language = command["language"]
                await self.prompt(PROMPTS[tool][self.language], f"{self.language}-IN")
                if tool == "request_keypad_consent":
                    self._prompted_at = now()
                self._result = asyncio.get_running_loop().create_future()
                return await asyncio.wait_for(self._result, CAPTURE_SECONDS)
        except Exception:
            return False
        finally:
            self._result = None
            self._prompted_at = None
            self._erase()
            try:
                if paused:
                    # Keep post-key audio and carrier buffering outside Sarvam's audio input.
                    await asyncio.sleep(MEDIA_DRAIN_SECONDS)
            finally:
                self.active = False
                if paused:
                    self.resume()


async def watch_keypad(config, call_id, keypad):
    """Claim only this call's commands and retry reporting without replaying an action."""
    endpoint = config["CANOPY_PUBLIC_URL"].rstrip("/") + "/api/bridge/keypad"
    params = {"call": call_id}
    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {config['CANOPY_BRIDGE_SECRET']}"}, timeout=3,
    ) as client:
        while True:
            try:
                response = await client.get(endpoint, params=params)
                response.raise_for_status()
                if response.status_code == 200:
                    command = response.json()
                    ok = await keypad.execute(command)
                    deadline = datetime.fromisoformat(command["deadline"])
                    while datetime.now(timezone.utc) < deadline:
                        try:
                            result = await client.put(endpoint, params={**params, "id": command["id"]}, json={"ok": ok})
                            result.raise_for_status()
                            break
                        except httpx.HTTPError:
                            await asyncio.sleep(.35)
            except (httpx.HTTPError, ValueError, TypeError, KeyError):
                pass
            await asyncio.sleep(.5)

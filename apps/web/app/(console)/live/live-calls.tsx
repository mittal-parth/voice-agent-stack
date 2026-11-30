"use client";

/** Join the selected phone call and show the worker-confirmed audio floor. */
import type { LiveBridgeCall, LiveBridgeCommand, LiveBridgeSnapshot } from "@canopy/core";
import { Button, EmptyState, Panel } from "@canopy/ui";
import { Headphones, Mic, MicOff, Phone } from "lucide-react";
import { createLocalAudioTrack, Room, RoomEvent, Track, type LocalAudioTrack } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import takeoverMock from "../../../../../docs/plan/ui-mocks/takeover.png";
import followUpMock from "../../../../../docs/plan/ui-mocks/overview.png";
import styles from "./live.module.css";

const endpoint = "/api/bridge/live";
const empty: LiveBridgeSnapshot = { floor: "agent", owner: null, turns: [] };
const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Keep the queue up to date while preserving a selected call through its final transition. */
export function LiveCalls() {
  const [calls, setCalls] = useState<LiveBridgeCall[] | null>(null);
  const [selected, setSelected] = useState<LiveBridgeCall | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const calls: LiveBridgeCall[] = await response.json();
        if (active) {
          setCalls(calls);
          setSelected((current) => current ?? calls[0] ?? null);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      } finally {
        if (active) timer = setTimeout(refresh, 2000);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return (
    <>
      <header className="page-header"><h1>Live calls</h1></header>
      {error && <p role="alert">Live calls are temporarily unavailable.</p>}
      <div className={styles.wall}>
        <Panel title="Active calls">
          {calls === null ? <p role="status">Loading calls…</p> : calls.length ? (
            <ul className={styles.calls}>
              {calls.map((call) => (
                <li key={call.id}>
                  <button type="button" aria-pressed={selected?.id === call.id} onClick={() => setSelected(call)}>
                    <Phone size={17} aria-hidden="true" />
                    <span><strong>{call.agent}</strong><small>Caller ending in {call.caller}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No active calls" />}
        </Panel>
        {selected && <SupervisorCall key={selected.id} call={selected} active={Boolean(calls?.some(({ id }) => id === selected.id))} />}
      </div>
    </>
  );
}

/** Manage browser audio and display the selected call without moving controls as turns arrive. */
function SupervisorCall({ call, active }: { call: LiveBridgeCall; active: boolean }) {
  const [snapshot, setSnapshot] = useState(empty);
  const [identity, setIdentity] = useState<string>();
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [error, setError] = useState("");
  const room = useRef<Room | null>(null);
  const mic = useRef<LocalAudioTrack | null>(null);
  const audio = useRef<HTMLDivElement>(null);
  const cursor = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      mic.current?.stop();
      void room.current?.disconnect();
      room.current = null;
    };
  }, []);

  /** Get the current floor and the next page of worker-timestamped turns. */
  async function command(connection: Room, command: LiveBridgeCommand) {
    const payload = await connection.localParticipant.performRpc({
      destinationIdentity: "canopy-bridge", method: "canopy.supervise", payload: JSON.stringify({ command, cursor: command === "status" ? cursor.current : 0 }),
      responseTimeout: 5000,
    });
    const update: LiveBridgeSnapshot = JSON.parse(payload);
    if (room.current !== connection) return;
    if (command === "status") cursor.current += update.turns.length;
    setSnapshot((previous) => ({ ...update, turns: command === "status" ? [...previous.turns, ...update.turns] : previous.turns }));
    return update;
  }

  useEffect(() => {
    if (!connected) return;
    const connection = room.current;
    if (!connection) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (!connection) return;
      try {
        await command(connection, "status");
      } catch {
        if (!stopped && room.current === connection && connection.state === "connected") {
          setError("The bridge lost contact. Rejoining will restore your audio controls.");
          await connection.disconnect();
        }
      } finally {
        if (!stopped) timer = setTimeout(refresh, 750);
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [connected]);

  /** Obtain a listen-only token and wire the room's remote audio to the browser. */
  async function listen() {
    setBusy(true);
    setError("");
    const connection = new Room();
    room.current = connection;
    try {
      const response = await fetch(`${endpoint}?id=${call.id}`, { method: "POST" });
      if (!response.ok) throw new Error();
      const { url, token } = await response.json();
      if (room.current !== connection) return;
      connection
        .on(RoomEvent.TrackSubscribed, (track) => {
          if (track.kind === Track.Kind.Audio) {
            const element = track.attach();
            audio.current?.append(element);
            if (element.paused) void element.play().catch(() => {});
          }
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((element) => element.remove()))
        .on(RoomEvent.AudioPlaybackStatusChanged, (playing) => {
          if (!playing) setError("Audio playback is blocked. Use Enable audio to listen.");
          else setError((current) => current.startsWith("Audio playback") ? "" : current);
        })
        .on(RoomEvent.LocalTrackUnpublished, () => {
          mic.current?.stop();
          mic.current = null;
          setMicLive(false);
        })
        .on(RoomEvent.Reconnecting, () => {
          mic.current?.stop();
          mic.current = null;
          setMicLive(false);
          void connection.disconnect();
        })
        .on(RoomEvent.Disconnected, () => {
          if (room.current !== connection) return;
          room.current = null;
          mic.current?.stop();
          mic.current = null;
          audio.current?.replaceChildren();
          setConnected(false);
          setMicLive(false);
        });
      await connection.connect(url, token);
      if (room.current !== connection) {
        await connection.disconnect();
        return;
      }
      setIdentity(connection.localParticipant.identity);
      setSnapshot(empty);
      cursor.current = 0;
      setConnected(true);
      await connection.startAudio();
    } catch {
      if (connection.state === "connected") {
        setError("Audio playback is blocked. Use Enable audio to listen.");
      } else {
        await connection.disconnect();
        if (mounted.current) setError("Could not join this call. Try listening again.");
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  /** Check browser permissions before asking the bridge to suspend the agent. */
  async function takeOver() {
    const connection = room.current;
    if (!connection) return;
    setBusy(true);
    setError("");
    let track: LocalAudioTrack | undefined;
    try {
      track = await createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
      if (room.current !== connection) return;
      mic.current = track;
      track.mediaStreamTrack.addEventListener("ended", () => {
        if (mic.current !== track) return;
        setMicLive(false);
        void connection.disconnect();
      }, { once: true });
      await command(connection, "takeover");
      const participant = connection.localParticipant;
      if (!participant.permissions?.canPublish) {
        // The room's permission update can arrive after the RPC acknowledgement.
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            connection.off(RoomEvent.ParticipantPermissionsChanged, changed);
            reject(new Error("Microphone permission was not granted by the room."));
          }, 2200);
          const changed = () => {
            if (!participant.permissions?.canPublish) return;
            clearTimeout(timer);
            connection.off(RoomEvent.ParticipantPermissionsChanged, changed);
            resolve();
          };
          connection.on(RoomEvent.ParticipantPermissionsChanged, changed);
          changed();
        });
      }
      await participant.publishTrack(track, { source: Track.Source.Microphone });
      if (room.current === connection && mic.current === track) setMicLive(true);
    } catch {
      if (track && room.current === connection) {
        await command(connection, "hand_back").catch(() => {});
      }
      if (mounted.current) setError(track
        ? "Takeover could not start. The bridge will return the call to the agent."
        : "Microphone unavailable. Check this site’s microphone permission and try again.");
    } finally {
      if (track && (room.current !== connection || !track.sid)) {
        track.stop();
        if (mic.current === track) mic.current = null;
      }
      if (mounted.current) setBusy(false);
    }
  }

  /** Ask the bridge to revoke the microphone and start returning the call. */
  async function handBack() {
    const connection = room.current;
    if (!connection) return;
    setBusy(true);
    setError("");
    try {
      await command(connection, "hand_back");
    } catch {
      await connection.disconnect();
      setError("The bridge will return the call to the agent. Rejoin to listen.");
    } finally {
      const track = mic.current;
      if (track) {
        track.stop();
        await connection.localParticipant.unpublishTrack(track).catch(() => {});
      }
      mic.current = null;
      setMicLive(false);
      setBusy(false);
    }
  }

  const mine = identity !== undefined && snapshot.owner === identity;
  const speaking = active && connected && snapshot.floor === "supervisor";
  const returning = active && connected && snapshot.floor === "returning";
  const connecting = active && connected && snapshot.floor === "connecting_mic";
  const ended = !active || snapshot.floor === "ended";
  const live = speaking && mine && micLive;
  const playbackBlocked = connected && error.startsWith("Audio playback");
  const state = ended ? "Call ended" : !connected ? "Ready to listen" : returning ? `Returning to ${call.agent}…` :
    connecting ? "Connecting microphone…" : speaking ? mine ? "You’re speaking" : "Supervisor speaking" : "Listening";
  const StateIcon = live ? Mic : connected ? Headphones : MicOff;

  return (
    <div className={styles.detail}>
      <header className={styles.callHeader}>
        <div><h2>{call.agent}</h2><p>Caller ending in <span className="mono">{call.caller}</span></p></div>
        <time dateTime={call.startedAt}>{time.format(new Date(call.startedAt))}</time>
        <AgentStamp agent={call.agent} />
      </header>
      <div className={styles.detailColumns}>
        <Panel title="Live transcript">
          <div className={styles.transcript} role="region" aria-label="Live transcript" tabIndex={0}>
            {snapshot.turns.length === 0 ? <EmptyState title={connected ? "Waiting for the first turn" : "Join the call to see its transcript"} /> : (
              <ol className="transcript">{snapshot.turns.map((turn, index) => (
                <li key={index} className={turn.role === "handoff" ? styles.transition : undefined}>
                  <strong>{turn.role === "agent" ? call.agent : turn.role === "user" ? "Caller" :
                    turn.role === "supervisor" ? turn.speaker === identity ? "You" : "Supervisor" :
                      turn.event === "takeover" && turn.speaker === identity ? "You took over" : turn.text}</strong>
                  <time dateTime={turn.at}>{time.format(new Date(turn.at))}</time>
                  {turn.role !== "handoff" && <p>{turn.text}</p>}
                  {turn.context && <p>Context passed to {call.agent}. {turn.context}</p>}
                </li>
              ))}</ol>
            )}
          </div>
        </Panel>
        <Panel title="Supervisor">
          <div className={`${styles.state} ${live || returning ? styles.attention : ""}`} role="status">
            <StateIcon size={21} aria-hidden="true" /><strong>{state}</strong>
          </div>
          <p className={styles.mic}><span data-live={live} />{live ? "Your mic is live." : "Your mic is off."}</p>
          {connected && !ended && <p className={styles.floor}>{speaking ? `${call.agent} is muted.` :
            returning ? "The caller is still connected." : connecting ? "The bridge is opening the audio floor." : `The caller hears ${call.agent}.`}</p>}
          {live && <p className={styles.floor}>Tell the caller you’re handing them back before you select Hand back.</p>}
          {error && !ended && <p role="alert">{error}</p>}
          <div className={styles.controls}>
            {!ended && (!connected ? <Button onClick={listen} disabled={busy}><Headphones size={17} aria-hidden="true" />{busy ? "Joining…" : "Listen"}</Button> :
              playbackBlocked ? <Button onClick={() => void room.current?.startAudio().catch(() => {})}>Enable audio</Button> :
              speaking && mine ? <Button onClick={handBack} disabled={busy}><Headphones size={17} aria-hidden="true" />Hand back to {call.agent}</Button> :
              <Button onClick={takeOver} disabled={busy || speaking || returning || connecting}><Mic size={17} aria-hidden="true" />
                {returning ? `Returning to ${call.agent}…` : connecting || busy ? "Connecting microphone…" : "Take over call"}</Button>)}
            {connected && <Button variant="outline" onClick={() => void room.current?.disconnect()}>Leave audio</Button>}
          </div>
          <div ref={audio} hidden />
        </Panel>
      </div>
    </div>
  );
}

/** Reuse the approved postage art from the design handoff. */
function AgentStamp({ agent }: { agent: string }) {
  const alternate = /follow|support/i.test(agent);
  const background = alternate ? followUpMock.src : takeoverMock.src;
  const crop = /support/i.test(agent) ? styles.support : alternate ? styles.followUp : styles.reminders;
  return <span aria-hidden="true" className={`${styles.stamp} ${crop}`} style={{ backgroundImage: `url(${background})` }} />;
}

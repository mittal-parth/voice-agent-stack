"use client";

/** Join the selected phone call and show the worker-confirmed audio floor. */
import type { BillFields, BridgeTurn, DocumentStatus, LiveBridgeCall, LiveBridgeCommand, LiveBridgeSnapshot } from "@canopy/core";
import { Button, StatusPill, Transcript } from "@canopy/ui";
import { ArrowDown, ArrowLeftRight, CircleAlert, Headphones, LogOut, MessageSquare, Mic, Phone, PhoneOff, QrCode, Volume2, VolumeX } from "lucide-react";
import { createLocalAudioTrack, Room, RoomEvent, Track, type LocalAudioTrack } from "livekit-client";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "./live.module.css";

const endpoint = "/api/bridge/live";
const empty: LiveBridgeSnapshot = { floor: "agent", owner: null, turns: [] };
const queueTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit",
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
          setCalls((previous) => previous && previous.length === calls.length && calls.every((call, index) =>
            call.id === previous[index].id && call.agent === previous[index].agent &&
            call.caller === previous[index].caller && call.startedAt === previous[index].startedAt &&
            call.documents === previous[index].documents && call.callbacks === previous[index].callbacks)
            ? previous : calls);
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
      <h1 className={styles.pageTitle}>Live calls</h1>
      <div className={styles.wall}>
        <aside className={styles.queue} aria-labelledby="active-calls-label">
          <div className={styles.queueHeader}>
            <h2 id="active-calls-label">Active calls</h2>
            {Boolean(calls?.length) && <span className={styles.count}>{calls?.length}</span>}
          </div>
          {calls?.length ? (
            <ul className={styles.calls}>
              {calls.map((call) => (
                <li key={call.id}>
                  <button type="button" aria-pressed={selected?.id === call.id} onClick={() => setSelected(call)}>
                    <span className={styles.callListName} title={call.agent}>{call.agent}</span>
                    <span className={styles.callListMeta} aria-hidden="true">··{call.caller}</span>
                    <span className="sr-only">Caller ending in {call.caller}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className={styles.queueEmpty} role="status">{calls === null && !error ? "Loading calls…" : error ? "Waiting for updates" : "No active calls"}</p>}
          {error && <p className={styles.queueError} role="alert">Couldn’t refresh calls. Retrying…</p>}
        </aside>
        {selected ? <SupervisorCall key={selected.id} call={selected} active={Boolean(calls?.some(({ id }) => id === selected.id))} /> :
          <div className={styles.emptyWorkspace}><Phone size={19} aria-hidden="true" /><p>Calls appear here once the caller answers.</p></div>}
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
  const [speakerOn, setSpeakerOn] = useState(false);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [error, setError] = useState("");
  const room = useRef<Room | null>(null);
  const mic = useRef<LocalAudioTrack | null>(null);
  const audio = useRef<HTMLDivElement>(null);
  const speakerEnabled = useRef(false);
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
    setSnapshot((previous) => {
      const hasTurns = command === "status" && update.turns.length > 0;
      if (!hasTurns && previous.floor === update.floor && previous.owner === update.owner &&
          previous.agentAvailable === update.agentAvailable && previous.keypadActive === update.keypadActive) return previous;
      return { ...update, turns: hasTurns ? [...previous.turns, ...update.turns] : previous.turns };
    });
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
          setError("The bridge lost contact. Rejoin to follow the transcript.");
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

  /** Attach playback only while the dashboard speaker is on. */
  function playIncoming(track: Track) {
    const element = track.attach();
    audio.current?.append(element);
    if (element.paused) void element.play().catch(() => {});
  }

  /** Join the transcript and keep incoming playback silent until the supervisor opts in. */
  async function join() {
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
          if (track.kind === Track.Kind.Audio && speakerEnabled.current) playIncoming(track);
        })
        .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((element) => element.remove()))
        .on(RoomEvent.AudioPlaybackStatusChanged, (playing) => {
          setPlaybackBlocked(speakerEnabled.current && !playing);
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
          speakerEnabled.current = false;
          setSpeakerOn(false);
          setPlaybackBlocked(false);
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
    } catch {
      await connection.disconnect();
      if (mounted.current) setError("Could not join this call. Try opening the transcript again.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  /** Toggle only this browser's remote playback. Microphone publishing follows the call floor. */
  function toggleSpeaker() {
    const connection = room.current;
    if (!connection) return;
    const enabled = !speakerEnabled.current;
    speakerEnabled.current = enabled;
    setSpeakerOn(enabled);
    setPlaybackBlocked(false);
    // LiveKit can restart and unmute attached elements when the local microphone opens.
    for (const remote of connection.remoteParticipants.values()) {
      for (const publication of remote.audioTrackPublications.values()) {
        const track = publication.audioTrack;
        if (!track) continue;
        if (enabled) playIncoming(track);
        else track.detach().forEach((element) => element.remove());
      }
    }
    if (enabled) void connection.startAudio().catch(() => {
      if (speakerEnabled.current && room.current === connection) setPlaybackBlocked(true);
    });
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
  const agentUnavailable = connected && snapshot.agentAvailable === false;
  const waitingForKeypad = connected && snapshot.keypadActive === true;
  const state = ended ? "Call ended" : !connected ? busy ? "Joining…" : "Ready to monitor" : returning ? "Returning to agent…" :
    connecting ? "Connecting mic…" : speaking ? mine ? live ? "Your mic is live" : "Taking over…" : "Supervisor speaking" :
      waitingForKeypad ? "Waiting for keypad" : agentUnavailable ? "Agent disconnected" : speakerOn ? "Listening" : "Transcript only";
  const StatusIcon = ended ? PhoneOff : live ? Mic : agentUnavailable ? CircleAlert : speakerOn ? Headphones : MessageSquare;

  return (
    <section className={styles.conversation} aria-label="Selected call">
      <header className={styles.toolbar}>
        <div className={styles.callIdentity}>
          <h2>{call.agent}</h2>
          <p><span aria-hidden="true">··{call.caller}</span><span className="sr-only">Caller ending in {call.caller}</span><span aria-hidden="true">/</span>
            <time dateTime={call.startedAt}>{queueTime.format(new Date(call.startedAt))}</time></p>
        </div>
        <div className={styles.audioControls} aria-label="Supervisor controls" role="group">
          <span role="status" className={styles.callStatus} data-state={live ? "live" : ended ? "ended" : "idle"}>
            <StatusIcon size={14} aria-hidden="true" />{state}</span>
          {!ended && (!connected ? <Button size="sm" onClick={join} disabled={busy}><MessageSquare aria-hidden="true" />{busy ? "Joining…" : "View transcript"}</Button> :
            speaking && mine ? <Button size="sm" onClick={handBack} disabled={busy || !live}><ArrowLeftRight aria-hidden="true" />Hand back</Button> :
            <Button size="sm" onClick={takeOver} disabled={busy || waitingForKeypad || speaking || returning || connecting}>
              <Mic aria-hidden="true" />Take over call</Button>)}
          {connected && !ended && <>
            <Button size="icon" variant="ghost" aria-label="Call speaker" aria-pressed={speakerOn}
              title={speakerOn ? "Mute call speaker" : "Unmute call speaker"} onClick={toggleSpeaker}>
              {speakerOn ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
            </Button>
            <Button size="icon" variant="ghost" aria-label="Leave call view" title="Leave call view"
              onClick={() => void room.current?.disconnect()}><LogOut aria-hidden="true" /></Button>
          </>}
        </div>
      </header>
      {error && !ended && <p className={styles.audioNotice} role="alert">{error}</p>}
      {connected && playbackBlocked && !ended && <p className={styles.audioNotice} role="status">Browser blocked call audio. Turn the speaker off and back on to retry.</p>}
      {agentUnavailable && !ended && !speaking && !returning && <p className={styles.audioNotice}>The caller is still connected. You can take over.</p>}
      <CallActivity call={call} active={!ended} />
      <Conversation turns={snapshot.turns} call={call} identity={identity} connected={connected} ended={ended} />
      <div ref={audio} hidden />
    </section>
  );
}

/** Follow new turns while leaving earlier messages steady when the supervisor scrolls back. */
function Conversation({ turns, call, identity, connected, ended }: {
  turns: BridgeTurn[];
  call: LiveBridgeCall;
  identity?: string;
  connected: boolean;
  ended: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [atLatest, setAtLatest] = useState(true);

  useEffect(() => {
    const panel = viewport.current;
    if (panel && following.current) panel.scrollTop = panel.scrollHeight;
  }, [turns.length]);

  return <section className={styles.thread}>
    <div className={styles.threadHeader}>
      <h3 id="live-transcript-label">Live transcript</h3>
    </div>
    <div className={styles.transcript} role="region" aria-labelledby="live-transcript-label" tabIndex={0} ref={viewport}
      onScroll={(event) => {
        const panel = event.currentTarget;
        const atEnd = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 48;
        following.current = atEnd;
        setAtLatest(atEnd);
      }}>
      <Transcript turns={turns} agent={call.agent} ownSpeaker={identity}
        emptyMessage={ended ? "No transcript was captured here." : connected ? "Waiting for the first words." : "Open the transcript to follow the conversation."} />
    </div>
    {!atLatest && <Button className={styles.latest} size="sm" variant="outline" onClick={() => {
      if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight;
      following.current = true;
      setAtLatest(true);
    }}><ArrowDown aria-hidden="true" />Jump to latest</Button>}
  </section>;
}

const billStateLabels: Record<DocumentStatus | "expired", string> = {
  awaiting_upload: "Awaiting photo", queued: "Queued", processing: "Reading photo",
  ready: "Ready", failed: "Could not read photo", expired: "Link expired",
};
const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const callbackTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
});

/** Show the agent’s bill and callback activity without requiring console actions. */
function CallActivity({ call, active }: { call: LiveBridgeCall; active: boolean }) {
  const [activity, setActivity] = useState<{
    status: DocumentStatus | "not_requested" | "expired";
    documentId?: string;
    uploadUrl?: string | null;
    qr?: string | null;
    fields?: BillFields | null;
    source?: string | null;
    callback?: { status: "proposed" | "confirmed"; slot: string } | null;
  }>();

  useEffect(() => {
    if (!active || (!call.documents && !call.callbacks)) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let last = "";
    async function poll() {
      try {
        const response = await fetch(`/api/bridge/live/bill?id=${encodeURIComponent(call.id)}`, { signal: abort.signal });
        if (!response.ok) return;
        const body = await response.text();
        if (body !== last && !abort.signal.aborted) {
          const next = JSON.parse(body);
          last = body;
          setActivity(next);
        }
      } catch {
        // Keep the last evidence visible while an activity update is temporarily unavailable.
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(poll, 3500);
      }
    }
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [active, call.callbacks, call.documents, call.id]);

  if (!activity || (activity.status === "not_requested" && !activity.callback)) return null;
  const fields = activity.fields;
  return <section className={styles.activity} aria-label="Agent activity">
    {activity.status !== "not_requested" && <div className={styles.activityItem}>
      <div className={styles.activitySummary}>
        <strong>Bill photo</strong>
        <span role="status"><StatusPill tone={activity.status === "ready" ? "good" :
          activity.status === "failed" || activity.status === "expired" ? "attention" : "neutral"}>
          {billStateLabels[activity.status]}
        </StatusPill></span>
        {activity.status === "ready" && activity.source && <span>Read by {activity.source}</span>}
        {activity.documentId && <Link href={`/documents?id=${encodeURIComponent(activity.documentId)}`}
          target="_blank" rel="noopener">Bill details</Link>}
      </div>
      {active && activity.status === "awaiting_upload" && activity.qr && activity.uploadUrl && <details className={styles.upload}>
        <summary><QrCode size={16} aria-hidden="true" />Show upload QR</summary>
        <Image src={activity.qr} width={156} height={156} alt="QR code for the caller’s bill upload link" unoptimized />
        <a href={activity.uploadUrl} target="_blank" rel="noreferrer">Open upload link</a>
      </details>}
      {activity.status === "ready" && fields && <dl className={styles.billFields}>
        {fields.bill_number && <div><dt>Bill number</dt><dd>{fields.bill_number.value}</dd></div>}
        {fields.amount_due_inr && <div><dt>Amount due</dt><dd>{
          typeof fields.amount_due_inr.value === "number" ? amount.format(fields.amount_due_inr.value) : fields.amount_due_inr.value}</dd></div>}
        {fields.due_date && <div><dt>Due date</dt><dd>{fields.due_date.value}</dd></div>}
      </dl>}
    </div>}
    {activity.callback && <div className={styles.activitySummary}>
      <strong>Callback</strong>
      <StatusPill tone={activity.callback.status === "confirmed" ? "good" : "neutral"}>
        {activity.callback.status === "confirmed" ? "Caller confirmed" : "Time offered"}
      </StatusPill>
      <time dateTime={activity.callback.slot}>{callbackTime.format(new Date(activity.callback.slot))} IST</time>
      {activity.callback.status === "confirmed" && <Link href="/callbacks" target="_blank" rel="noopener">Callback queue</Link>}
    </div>}
  </section>;
}

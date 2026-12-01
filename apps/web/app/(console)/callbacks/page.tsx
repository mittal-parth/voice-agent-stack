/** Show confirmed callback requests, promised slots, and dispatch outcomes. */
import { CALLBACK_TIME_ZONE } from "@canopy/core";
import { DataTable, EmptyState, Panel, StatusPill } from "@canopy/ui";
import { repository } from "../../../lib/canopy";

const date = new Intl.DateTimeFormat("en-IN", {
  timeZone: CALLBACK_TIME_ZONE, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
});

const labels = {
  queued: "Queued", dispatching: "Dispatching", sent: "Sent to Sarvam",
  blocked: "Blocked", needs_review: "Needs review",
} as const;

const tones: Partial<Record<keyof typeof labels, "good" | "attention">> = {
  sent: "good", blocked: "attention", needs_review: "attention",
};

export default async function CallbacksPage() {
  const db = repository();
  const callbacks = db ? await db.listCallbacks() : [];
  return <>
    <header className="page-header"><h1>Callbacks</h1></header>
    <Panel title="Callback queue">
      {!db ? <EmptyState title="Callback storage is unavailable" /> :
        callbacks.length === 0 ? <EmptyState icon="calendar" title="No confirmed callbacks yet" /> :
          <DataTable scrollLabel="Callback queue" headers={["Caller", "Agent", "Requested time", "Confirmed slot (IST)", "Reason", "Status"]}
            rows={callbacks.map((callback) => [
              <span className="mono" key="caller">{callback.calls.phone_number}</span>,
              callback.calls.agents.name,
              callback.phrase,
              <time dateTime={callback.scheduled_at} key="time">{date.format(new Date(callback.scheduled_at))}</time>,
              callback.reason,
              <div key="status">
          <StatusPill tone={tones[callback.status] ?? "neutral"}>
            {callback.status === "sent" && callback.calls.sarvam_call_id.startsWith("bridge:") ? "Sent to bridge" : labels[callback.status]}
          </StatusPill>
                {callback.status_detail && <p>{callback.status_detail}</p>}
              </div>,
            ])}
          />}
    </Panel>
  </>;
}

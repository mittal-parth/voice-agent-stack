/** Show finished calls and let supervisors start an outbound attempt. */
import { Card, CardContent, CardHeader, CardTitle, Input, Button, DataTable, EmptyState, Panel, StatusPill, Transcript } from "@canopy/ui";
import type { ConsoleCall } from "@canopy/db";
import Link from "next/link";
import { requireSupervisor } from "../../lib/auth";
import { repository } from "../../lib/canopy";
import { callNow } from "./actions";
import styles from "./overview.module.css";

const messages: Record<string, string> = {
  "sign-out": "Sign-out failed. Try again.",
  "invalid-call": "Select a configured agent and enter a phone number with country code.",
  "call-config": "Set up Sarvam and the public webhook URL before placing a call.",
  "call-unconfirmed": "Sarvam did not confirm the attempt. Check its call log before retrying.",
  blocked: "The contact is blocked by the pre-dial gate.",
};

const dayKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});
const dayLabel = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/** Plot daily counts from the same saved records as the finished-call list. */
function CallActivityChart({ calls, now }: { calls: ConsoleCall[]; now: Date }) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - (6 - index) * 86_400_000);
    return { key: dayKey.format(date), label: dayLabel.format(date), count: 0 };
  });
  const counts = new Map(days.map((day) => [day.key, day]));
  for (const call of calls) {
    const timestamp = new Date(call.finished_at);
    if (!Number.isFinite(timestamp.getTime())) continue;
    const day = counts.get(dayKey.format(timestamp));
    if (day) day.count++;
  }
  const peak = Math.max(1, ...days.map((day) => day.count));

  return <div className={styles.chart}>
    <p>{calls.length === 30 ? "Past 7 days in IST, from the 30 most recent saved calls." : "Past 7 days in IST."}</p>
    <ol className={styles.bars} aria-label="Finished call count by day">
      {days.map(({ key, label, count }) => <li key={key} aria-label={`${label}: ${count} finished ${count === 1 ? "call" : "calls"}`}>
        <span className={styles.barCount} aria-hidden="true">{count}</span>
        <span className={styles.barTrack} aria-hidden="true">
          <span className={styles.bar} style={{ blockSize: `${100 * count / peak}%` }} />
        </span>
        <time className={styles.barDate} dateTime={key} aria-hidden="true">{label}</time>
      </li>)}
    </ol>
  </div>;
}

export default async function ConsolePage({ searchParams }: PageProps<"/">) {
  await requireSupervisor();
  const { error, queued, call } = await searchParams;
  const db = repository();
  const [agents, calls] = db ? await Promise.all([db.listAgents(), db.listCalls()]) : [[], []];
  const callableAgents = agents.filter((agent) => agent.outbound_config);
  const selected = calls.find((record) => record.id === call) ?? calls[0];
  const selectedAgent = selected && agents.find((agent) => agent.id === selected.agent_id)?.name;

  // Efferd dashboard 3's four-card summary uses the same records as the console below.
  const metrics = [
    ["Linked agents", agents.length, null],
    ["Outbound ready", callableAgents.length, agents.length],
    ["Recent finished calls", calls.length, null],
    ["Connected in recent calls", calls.filter((entry) => entry.outcome === "connected").length, calls.length],
  ] as const;

  return (
    <>
      <header className="page-header"><h1>Overview</h1></header>
      {typeof error === "string" && messages[error] && <p role="alert">{messages[error]}</p>}
      {queued && <p role="status">Call queued. <Link href="/live">Open live calls</Link> to listen after the caller answers.</p>}
      {!db && <p role="status">Connect the server to Supabase to load agents and calls.</p>}
      <div className="metrics">{metrics.map(([label, value, total]) => (
        <Card key={label} className="metric-tile"><CardHeader><CardTitle>{label}</CardTitle></CardHeader>
          <CardContent>{db ? value : "—"}
            {db && total !== null && <small> of {total}</small>}
          </CardContent>
          {db && value > 0 && <div className="metric-tide" aria-hidden="true"
            style={{ height: total ? `${10 + 50 * value / total}%` : "16%" }} />}</Card>
      ))}</div>
      <Panel title="Call now">
        {callableAgents.length === 0 ? (
          <EmptyState icon="headphones" title="No outbound agents" action={<Link href="/agents">Link an agent</Link>} />
        ) : (
          <form action={callNow} className="inline-form">
            <label>Agent<select name="agentId" required>
              {callableAgents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select></label>
            <label>Phone number<Input name="phoneNumber" type="tel" placeholder="+91…" required /></label>
            <Button>Call now</Button>
          </form>
        )}
      </Panel>
      {db && <Panel title="Finished calls per day"><CallActivityChart calls={calls} now={new Date()} /></Panel>}
      <div className="columns calls">
        <Panel title="Finished calls">
          {calls.length === 0 ? <EmptyState icon="landline" title="No finished calls yet" /> : (
            <DataTable headers={["Caller", "Outcome", "Finished"]} rows={calls.map((record) => [
              <Link key="number" href={`/?call=${record.id}`} aria-current={selected?.id === record.id ? "true" : undefined}>{record.phone_number}</Link>,
              <StatusPill key="outcome" tone={record.outcome === "connected" ? "good" : "neutral"}>{record.outcome.replaceAll("_", " ")}</StatusPill>,
              <time key="time" dateTime={record.finished_at}>{new Date(record.finished_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}</time>,
            ])} />
          )}
        </Panel>
        <Panel title={selectedAgent ?? "Transcript"}>
          <div className={styles.transcript} role="region" aria-label="Saved call transcript" tabIndex={0}>
            <Transcript turns={selected?.transcript ?? []} agent={selectedAgent} />
          </div>
          {selected && <Link href={`/compliance?call=${selected.id}`}>View compliance evidence</Link>}
        </Panel>
      </div>
    </>
  );
}

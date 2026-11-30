/** Show finished calls and let supervisors start an outbound attempt. */
import { Card, CardContent, CardHeader, CardTitle, Input, Button, DataTable, EmptyState, Panel, StatusPill, Transcript } from "@canopy/ui";
import Link from "next/link";
import { requireSupervisor } from "../../lib/auth";
import { repository } from "../../lib/canopy";
import { callNow } from "./actions";

const messages: Record<string, string> = {
  "sign-out": "Sign-out failed. Try again.",
  "invalid-call": "Select a configured agent and enter a phone number with country code.",
  "call-config": "Set up Sarvam and the public webhook URL before placing a call.",
  "call-unconfirmed": "Sarvam did not confirm the attempt. Check its call log before retrying.",
  blocked: "The contact is blocked by the pre-dial gate.",
};

export default async function ConsolePage({ searchParams }: PageProps<"/">) {
  await requireSupervisor();
  const { error, queued, call } = await searchParams;
  const db = repository();
  const [agents, calls] = db ? await Promise.all([db.listAgents(), db.listCalls()]) : [[], []];
  const callableAgents = agents.filter((agent) => agent.outbound_config);
  const selected = calls.find((record) => record.id === call) ?? calls[0];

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
        <Panel title={selected ? agents.find((agent) => agent.id === selected.agent_id)?.name ?? "Transcript" : "Transcript"}>
          <Transcript turns={selected?.transcript ?? []} />
        </Panel>
      </div>
    </>
  );
}

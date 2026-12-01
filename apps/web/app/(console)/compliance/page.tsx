/** Display call audit findings, pre-dial decisions, and the active calling policy. */
import { disclosureCapability, getCallingWindow, type AuditFinding } from "@canopy/core";
import type { RecordedGateDecision } from "@canopy/db";
import { Input, Button, DataTable, EmptyState, EvidencePanel, Panel, StatusPill, Transcript } from "@canopy/ui";
import { Clock3, Download, Flag, ShieldOff } from "lucide-react";
import Link from "next/link";
import { repository } from "../../../lib/canopy";
import { saveCompliancePolicy } from "./actions";

const findingLabels: Record<AuditFinding["code"], string> = {
  missing_ai_disclosure: "AI disclosure missing",
  missing_recording_disclosure: "Recording disclosure missing",
  missing_opt_out: "Opt-out explanation missing",
  opt_out_unacknowledged: "Caller’s opt-out went unacknowledged",
  abusive_language: "Potential abusive language",
  outcome_mismatch: "Outcome conflicts with transcript",
  missing_transcript: "Connected call has no agent transcript",
};

const date = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});

/** Show the policy inputs Harbor saved when this attempt was evaluated. */
function DecisionDetails({ decision }: { decision: RecordedGateDecision }) {
  const window = getCallingWindow(decision.policy.purpose);
  return <div>
    <StatusPill tone={decision.allowed ? "good" : "attention"}>{decision.allowed ? "Allowed" : "Blocked"}</StatusPill>
    <p>{decision.reason}</p>
    <details>
      <summary>What was checked</summary>
      <ul>
        <li>Calling window {window.start}–{window.end} in {decision.time_zone} ({decision.policy.purpose.replaceAll("_", " ")}).</li>
        <li>Caller ID {decision.caller_id || "unavailable"}{decision.policy.callerIdPrefix && `, additional required prefix ${decision.policy.callerIdPrefix}`}.</li>
        <li>Harbor’s opt-out list and a limit of {decision.policy.maxAttemptsPerDay} reserved attempts per contact in 24 hours.</li>
        <li>External contact preference registry {decision.registry === "unavailable" ? "unavailable" : `${decision.registry} (test fixture)`}.</li>
      </ul>
      {decision.reserved && <p>This decision reserved an attempt.</p>}
    </details>
  </div>;
}

export default async function CompliancePage({ searchParams }: PageProps<"/compliance">) {
  const query = await searchParams;
  const db = repository();
  const callId = typeof query.call === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(query.call) ? query.call : null;
  const [policy, audited, decisions, audit] = db ? await Promise.all([
    db.getCompliancePolicy(), db.listFlaggedCalls(), db.listComplianceDecisions(),
    callId ? db.getCallAudit(callId) : null,
  ]) : [null, [], [], null] as const;
  const selected = callId ? audit : audited[0];
  const decisionId = selected?.calls.gate_decision?.decisionId;
  const preDial = decisionId ? decisions.find((item) => item.id === decisionId)
    ?? await db?.getComplianceDecision(decisionId) : null;
  const window = policy && getCallingWindow(policy.purpose);

  return <>
    <header className="page-header">
      <h1>Compliance</h1>
      <Link href="/dial-lists" className="button button-outline">Dial lists</Link>
    </header>
    {!db && <EmptyState title="Compliance storage is unavailable" />}
    {db && <div className="columns">
      <Panel title="Compliance inbox">
        {audited.length === 0 ? <EmptyState icon="flag" title="No flagged calls" /> :
          <DataTable scrollLabel="Flagged calls" headers={["Caller", "Status"]} rows={audited.map((item) => [
            <div key={item.call_id}>
              <Link href={`/compliance?call=${item.call_id}`}
                aria-current={selected?.call_id === item.call_id ? "true" : undefined}>
                <span className="mono">{item.calls.phone_number}</span>
              </Link>
              <div style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{item.calls.agents.name}</div>
            </div>,
            <StatusPill key="status" tone={item.opted_out ? "neutral" : "attention"}>
              {item.opted_out ? "Opted out" : "Needs review"}
            </StatusPill>,
          ])} />}
      </Panel>
      {callId && !selected && <EmptyState title="No audit is available for this call yet" />}
      {selected && <EvidencePanel title="Call evidence">
        <div className="evidence-meta">
          <strong>{selected.calls.agents.name}</strong>
          <span><Clock3 size={14} aria-hidden="true" /><time dateTime={selected.calls.finished_at}>{date.format(new Date(selected.calls.finished_at))} IST</time></span>
          <span>Recorded outcome <StatusPill>{selected.calls.outcome.replaceAll("_", " ")}</StatusPill></span>
        </div>
        {preDial && <section className="audit-findings">
          <h3>Pre-dial decision</h3>
          <DecisionDetails decision={preDial} />
        </section>}
        {selected.opted_out && <p className="suppression"><ShieldOff size={16} aria-hidden="true" />Added to the suppression list.</p>}
        <section className="audit-findings">
          <h3><Flag size={15} aria-hidden="true" /> Findings ({selected.findings.length})</h3>
          <p>The audit looks for disclosure and opt-out wording, abusive language, missing transcripts, and outcome mismatches.</p>
          <ul>{selected.findings.map((finding) => <li key={finding.code}>
            <strong>{findingLabels[finding.code]}</strong>
            {finding.excerpt && <blockquote>{finding.excerpt}</blockquote>}
          </li>)}</ul>
        </section>
        <details className="evidence-transcript"><summary>Call transcript</summary>
        <Transcript turns={selected.calls.transcript.filter((turn) =>
          turn && typeof turn === "object" && (typeof turn.text === "string" || typeof turn.en_text === "string")
        ).map((turn) => ({
          role: typeof turn.role === "string" ? turn.role : undefined,
          text: typeof turn.text === "string" ? turn.text : undefined,
          en_text: typeof turn.en_text === "string" ? turn.en_text : undefined,
        }))} />
        </details>
        <a className="button button-outline evidence-export" href={`/api/compliance/evidence/${selected.call_id}`}>
          <Download size={15} aria-hidden="true" />Export evidence JSON
        </a>
      </EvidencePanel>}
    </div>}
    {db && <Panel title="Recent pre-dial decisions">
      {decisions.length === 0 ? <EmptyState title="No contacts checked yet" /> :
        <DataTable scrollLabel="Pre-dial decisions" headers={["Caller", "Agent", "Source", "Decision", "Checked (IST)"]}
          rows={decisions.map((item) => [
            <span className="mono" key="caller">{item.phone_number}</span>,
            item.agents.name,
            { call_now: "Call now", callback: "Callback", dial_list: "Dial list" }[item.source],
            <DecisionDetails key="decision" decision={item} />,
            <time key="time" dateTime={item.evaluated_at}>{date.format(new Date(item.evaluated_at))}</time>,
          ])} />}
    </Panel>}
    {policy && window && <Panel title="Calling policy">
      {query.error && <p role="alert">Check the time zone, caller ID prefix, and attempt limit.</p>}
      {query.saved && <p role="status">Calling policy saved.</p>}
      <p>Current calling window {window.start}–{window.end} in the contact’s time zone.</p>
      <details>
        <summary>Agent disclosure instructions</summary>
        <p>In Sarvam, apply these instructions to each agent and commit the version. Put the introduction and applicable recording notice in the greeting.</p>
        <p>{disclosureCapability.sarvam.promptSnippet}</p>
      </details>
      <form action={saveCompliancePolicy} className="form-stack">
        <label>Call purpose
          <select name="purpose" defaultValue={policy.purpose}>
            <option value="service">Service</option>
            <option value="promotion">Promotional</option>
            <option value="loan_recovery">Regulated loan recovery</option>
            <option value="microfinance_recovery">Microfinance loan recovery</option>
          </select>
        </label>
        <label>Default contact time zone
          <Input name="timeZone" maxLength={80} defaultValue={policy.defaultTimeZone} required />
        </label>
        <label>Maximum attempts in 24 hours
          <Input name="attempts" type="number" min="1" max="10" defaultValue={policy.maxAttemptsPerDay} required />
        </label>
        <label>Additional caller ID prefix
          <Input name="callerIdPrefix" defaultValue={policy.callerIdPrefix} placeholder="+911601" maxLength={16} />
        </label>
        <Button>Save calling policy</Button>
      </form>
    </Panel>}
  </>;
}

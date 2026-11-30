/** Shared, accessible primitives for Canopy console pages. */
import type {
  ButtonProps, EmptyStateProps, LiveCallProps, PanelProps, StatusProps, TableProps, TimelineEvent, TranscriptTurn,
} from "./types";

export function Button({ variant = "primary", className = "", ...props }: ButtonProps) {
  return <button className={`button button-${variant} ${className}`} {...props} />;
}

export function Panel({ title, children }: PanelProps) {
  return <section className="panel"><h2>{title}</h2>{children}</section>;
}

export function StatusPill({ tone = "neutral", children }: StatusProps) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function EmptyState({ title, action }: EmptyStateProps) {
  return <div className="empty-state"><p>{title}</p>{action && <div>{action}</div>}</div>;
}

export function DataTable({ headers, rows, scrollLabel }: TableProps) {
  const scrollRegion = scrollLabel ? { role: "region", "aria-label": scrollLabel, tabIndex: 0 } : undefined;
  return (
    <div className="table-scroll" {...scrollRegion}>
      <table>
        <thead><tr>{headers.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function Transcript({ turns }: { turns: TranscriptTurn[] }) {
  if (!turns.length) return <EmptyState title="No transcript available" />;
  return <ol className="transcript">{turns.map((turn, index) => (
    <li key={index}>
      <strong>{turn.role === "user" ? "Caller" : turn.role === "agent" ? "Agent" : turn.role ?? "Speaker"}</strong>
      <p>{turn.text ?? turn.en_text ?? ""}</p>
    </li>
  ))}</ol>;
}

export function Timeline({ events }: { events: TimelineEvent[] }) {
  return <ol className="timeline">{events.map(({ time, label }, index) => (
    <li key={index}><span className="mono">{time}</span><span>{label}</span></li>
  ))}</ol>;
}

export function LiveCallCard({ agent, caller, status, stamp, action }: LiveCallProps) {
  return <article className="live-call">
    {stamp}
    <div><strong>{agent}</strong><p className="mono">{caller}</p></div>
    <StatusPill tone="good">{status}</StatusPill>
    {action}
  </article>;
}

export function EvidencePanel({ title, children }: PanelProps) {
  return <Panel title={title}><div className="evidence">{children}</div></Panel>;
}

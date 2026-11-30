/** Shared, accessible primitives for Canopy console pages. */
import type {
  EmptyStateProps, LiveCallProps, PanelProps, StatusProps, TableProps, TimelineEvent, TranscriptTurn,
} from "./types";

export { Button } from "./button";
export { Input } from "./input";
export { Card, CardContent, CardHeader, CardTitle } from "./card";
import { Card, CardHeader, CardContent } from "./card";
import { Badge } from "./badge";
import { Table, TableBody, TableHeader, TableHead, TableRow, TableCell } from "./table";

export function Panel({ title, children }: PanelProps) {
  return <Card><CardHeader><h2>{title}</h2></CardHeader><CardContent>{children}</CardContent></Card>;
}

export function StatusPill({ tone = "neutral", children }: StatusProps) {
  return <Badge variant="secondary" className={`pill pill-${tone}`}>{children}</Badge>;
}

export function EmptyState({ title, action, icon }: EmptyStateProps) {
  return <div className="empty-state">{icon && <span aria-hidden="true" className="empty-icon" style={{ backgroundImage: `url(/art/${icon}.png)` }} />}<p>{title}</p>{action && <div>{action}</div>}</div>;
}

export function DataTable({ headers, rows, scrollLabel }: TableProps) {
  const scrollRegion = scrollLabel ? { role: "region", "aria-label": scrollLabel, tabIndex: 0 } : undefined;
  return (
    <div className="table-scroll" {...scrollRegion}>
      <Table>
        <TableHeader><TableRow>{headers.map((heading) => <TableHead key={heading} scope="col">{heading}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{rows.map((row, index) => <TableRow key={index}>{row.map((cell, column) => <TableCell key={column}>{cell}</TableCell>)}</TableRow>)}</TableBody>
      </Table>
    </div>
  );
}

export function Transcript({ turns }: { turns: TranscriptTurn[] }) {
  if (!turns.length) return <EmptyState icon="speech-bubble" title="No transcript available" />;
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

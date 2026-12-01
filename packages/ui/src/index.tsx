/** Shared, accessible primitives for Canopy console pages. */
import type {
  EmptyStateProps, LiveCallProps, PanelProps, StatusProps, TableProps, TimelineEvent, TranscriptProps,
} from "./types";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";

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
  const Icon = tone === "good" ? CircleCheck : tone === "attention" ? TriangleAlert : Info;
  return <Badge variant="secondary" className={`pill pill-${tone}`}><Icon aria-hidden="true" />{children}</Badge>;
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

const transcriptTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Render the same chat for live calls and saved call records. */
export function Transcript({ turns, agent = "Agent", ownSpeaker, emptyMessage = "No transcript available" }: TranscriptProps) {
  if (!turns.length) return <p className="chat-empty">{emptyMessage}</p>;
  return <ol className="chat-transcript">{turns.map((turn, index) => {
    const role = turn.role?.toLowerCase();
    const isAgent = role === "agent" || role === "assistant" || role === "bot";
    const isCaller = role === "user" || role === "caller" || role === "customer";
    const isOwn = Boolean(ownSpeaker && turn.speaker === ownSpeaker);
    const text = turn.text?.trim() || turn.en_text?.trim();
    const timestamp = turn.at ? new Date(turn.at) : null;
    const time = timestamp && Number.isFinite(timestamp.getTime())
      ? <time dateTime={turn.at}>{transcriptTime.format(timestamp)}</time> : null;
    if (!text && !turn.context) return null;
    if (role === "handoff" || role === "workflow" || role === "keypad") {
      return <li className="chat-event" key={index}>
        <div><span>{role === "keypad" ? "Keypad" : turn.event === "takeover" && isOwn ? "You took over" : text}</span>{time}</div>
        {role === "keypad" && <p>{text}</p>}
        {turn.context && <p>Context passed to {agent}. {turn.context}</p>}
      </li>;
    }
    const speaker = isAgent ? agent : isCaller ? "Caller" : role === "supervisor" ? isOwn ? "You" : "Supervisor" : turn.role || "Speaker";
    return <li className="chat-message" data-speaker={isAgent ? "agent" : role === "supervisor" ? "supervisor" : "caller"} key={index}>
      <div><strong>{speaker}</strong>{time}</div>
      <p dir="auto">{text}</p>
    </li>;
  })}</ol>;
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

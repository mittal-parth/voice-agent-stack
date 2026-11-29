/** Display a repeatable example of each shared console component. */
import { Button, DataTable, EmptyState, EvidencePanel, LiveCallCard, Panel, StatusPill, Timeline, Transcript } from "@canopy/ui";

export default function GalleryPage() {
  return (
    <>
      <header className="page-header"><h1>Component gallery</h1></header>
      <div className="columns">
        <Panel title="Live call and status">
          <LiveCallCard agent="Reminders" caller="+1 202 555 0123" status="Listening" action={<Button variant="outline">Listen</Button>} />
          <p><StatusPill tone="attention">Overdue</StatusPill></p>
        </Panel>
        <Panel title="Calls"><DataTable headers={["Agent", "Outcome"]} rows={[["Reminders", "Connected"]]} /></Panel>
        <Panel title="Transcript"><Transcript turns={[{ role: "agent", en_text: "Can you hear me clearly?" }, { role: "user", en_text: "Yes." }]} /></Panel>
        <Panel title="Timeline"><Timeline events={[{ time: "10:30", label: "Call connected" }, { time: "10:32", label: "Call ended" }]} /></Panel>
        <EvidencePanel title="Evidence">Caller confirmed they could hear the agent.</EvidencePanel>
        <Panel title="Empty state"><EmptyState title="No finished calls yet" /></Panel>
      </div>
    </>
  );
}

/** Upload contact lists and show the individual pre-dial results. */
import { randomUUID } from "node:crypto";
import { Input, Button, DataTable, EmptyState, Panel, StatusPill } from "@canopy/ui";
import Link from "next/link";
import { repository } from "../../../lib/canopy";
import { isComplianceFixture } from "../../../lib/compliance";
import { uploadDialList } from "./actions";

const statusLabels = {
  checking: "Checking contacts", blocked: "All contacts blocked",
  preview: "Reviewed", submitted: "Submitted to Sarvam", needs_review: "Needs review",
};

export default async function DialListsPage({ searchParams }: PageProps<"/dial-lists">) {
  const query = await searchParams;
  const db = repository();
  const fixture = isComplianceFixture();
  const [agents, lists] = db ? await Promise.all([db.listAgents(), db.listDialLists()]) : [[], []];
  const selected = lists.find(({ id }) => id === query.list) ?? lists[0];

  return <>
    <header className="page-header">
      <h1>Dial lists</h1>
      <Link href="/compliance" className="button button-outline">Compliance</Link>
    </header>
    <div className="columns">
      <Panel title="Review a CSV">
        {query.error && <p role="alert">{query.error === "csv"
          ? "Use 1–50 unique E.164 numbers with an optional valid IANA time zone."
          : "Check the list name, agent, campaign and CSV file."}</p>}
        <form action={uploadDialList} className="form-stack">
          <input name="id" type="hidden" value={randomUUID()} />
          {!fixture && <input name="campaignId" type="hidden" value="" />}
          <label>List name<Input name="name" maxLength={120} required /></label>
          <label>Agent<select name="agentId" required>
            <option value="">Select an agent</option>
            {agents.filter(({ outbound_config }) => outbound_config).map(({ id, name }) =>
              <option key={id} value={id}>{name}</option>)}
          </select></label>
          {fixture && <label>Campaign ID<Input name="campaignId" maxLength={160} required /></label>}
          <label>Contact CSV<Input type="file" name="contacts" accept=".csv,text/csv" required
            aria-describedby="csv-layout" /></label>
          <p id="csv-layout">Use a <code>phone_number</code> column and an optional <code>time_zone</code> column. Up to 50 contacts.</p>
          <Button disabled={!db || !agents.some(({ outbound_config }) => outbound_config)}>
            {fixture ? "Check and submit contacts" : "Check contacts"}
          </Button>
        </form>
      </Panel>
      <Panel title="Recent dial lists">
        {lists.length === 0 ? <EmptyState icon="book" title="No dial lists yet" /> :
          <DataTable scrollLabel="Recent dial lists" headers={["List", "Status"]} rows={lists.map((list) => [
            <Link key={list.id} href={`/dial-lists?list=${list.id}`}
              aria-current={selected?.id === list.id ? "true" : undefined}>{list.name}</Link>,
            statusLabels[list.status],
          ])} />}
      </Panel>
    </div>
    {selected && <Panel title={selected.name}>
      <p role="status">{statusLabels[selected.status]}</p>
      {selected.cohort_id && <p>Cohort <span className="mono">{selected.cohort_id}</span></p>}
      {selected.results.length > 0 && <DataTable scrollLabel="Contact decisions" headers={["Contact", "Decision", "Reason"]}
        rows={selected.results.map((result) => [
          <span className="mono" key="contact">{result.phoneNumber}</span>,
          <StatusPill key="status" tone={result.allowed ? "good" : "attention"}>
            {result.allowed ? "Allowed" : "Blocked"}
          </StatusPill>,
          result.reason,
        ])} />}
    </Panel>}
  </>;
}

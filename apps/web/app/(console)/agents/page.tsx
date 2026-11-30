/** Link agents in Canopy and track their Sarvam setup. */
import { listMcpAgents, type SarvamMcpAgent, type SarvamOAuthState } from "@canopy/sarvam";
import { capabilities } from "@canopy/core";
import { Input, Button, Panel, StatusPill } from "@canopy/ui";
import { repository } from "../../../lib/canopy";
import { createAgentDraft, installCapability, linkAgent, saveCapabilities } from "../actions";
import { requireSupervisor } from "../../../lib/auth";
import { connectionExpiry, oauthKey, openConnection, sealConnection } from "../../../lib/sarvam-connect";

export default async function AgentsPage({ searchParams }: PageProps<"/agents">) {
  const supervisor = await requireSupervisor();
  const query = await searchParams;
  const db = repository();
  const [agents, installations] = db ? await Promise.all([db.listAgents(), db.listInstallations()]) : [[], new Set<string>()];
  const key = oauthKey();
  let remoteAgents: SarvamMcpAgent[] = [];
  let connected = false;
  let sarvamUnavailable = false;
  if (db && key) {
    try {
      const sealed = await db.readMcpConnection(supervisor.sub);
      if (sealed) {
        const connection = openConnection<SarvamOAuthState>(sealed, key, supervisor.sub);
        const previousToken = connection.tokens?.access_token;
        remoteAgents = await listMcpAgents(connection);
        connected = true;
        if (connection.tokens?.access_token !== previousToken) {
          await db.writeMcpConnection(supervisor.sub, sealConnection(connection, key, supervisor.sub), connectionExpiry(connection));
        }
      }
    } catch {
      sarvamUnavailable = true;
    }
  }
  const selected = remoteAgents.find((agent) => agent.app_id === query.remote);
  const messages: Record<string, string> = {
    "mcp-config": "Set the server encryption key and public URL before connecting Sarvam.",
    "mcp-connect": "Could not connect to Sarvam. You can still link an agent below.",
    "mcp-install": "Could not install the capability. Check its configuration in Sarvam before retrying.",
    "mcp-create": "Sarvam did not confirm the draft. Check the workspace before retrying.",
  };

  return (
    <>
      <header className="page-header"><h1>Agents</h1></header>
      {!db && <p role="status">Connect the server to Supabase to manage agents.</p>}
      {typeof query.error === "string" && <p role="alert">{messages[query.error] ?? "Check the agent details and try again."}</p>}
      {sarvamUnavailable && <p role="status">Your Sarvam connection needs attention. Connect again or link an agent below.</p>}
      {typeof query.draft === "string" && <p role="status">Draft created. Open Sarvam to commit it before linking.</p>}
      {query.linked && <p role="status">Agent linked.</p>}
      {query.saved && <p role="status">Capability selection saved.</p>}
      {query.installed && <p role="status">Capability installed on the draft. Commit it in Sarvam before using it.</p>}
      <div className="columns">
        <Panel title="Link an agent">
          <form action={linkAgent} className="form-stack">
            <label>Agent name<Input name="name" defaultValue={selected?.app_name} required maxLength={120} /></label>
            <label>Sarvam agent ID<Input name="agentId" defaultValue={selected?.app_id ?? (typeof query.draft === "string" ? query.draft : undefined)} required maxLength={160} /></label>
            <label>Committed version<Input name="version" type="number" min="1" step="1" defaultValue={selected?.app_version} required /></label>
            <label>Outbound connection ID<Input name="connectionId" required maxLength={160} /></label>
            <label>Caller ID<Input name="callerId" type="tel" placeholder="+91…" required /></label>
            <Button disabled={!db}>Link agent</Button>
          </form>
        </Panel>
        <Panel title="Sarvam setup">
          {connected ? (
            <>
              <p><StatusPill tone="good">Connected</StatusPill></p>
              {remoteAgents.length > 0 && <ul className="checklist">{remoteAgents.map((agent) => (
                <li key={agent.app_id}><a href={`/agents?remote=${encodeURIComponent(agent.app_id)}`}>{agent.app_name}</a></li>
              ))}</ul>}
              <form action={createAgentDraft} className="form-stack">
                <label>New draft name<Input name="name" maxLength={120} required /></label>
                <Button variant="outline">Create a Sarvam draft</Button>
              </form>
            </>
          ) : (
            <form method="post" action="/api/sarvam/connect">
              <Button variant="outline" disabled={!db || !key}>Connect Sarvam</Button>
            </form>
          )}
          <ol className="checklist">
            <li><a href="https://indus.sarvam.ai/samvaad" target="_blank" rel="noreferrer">Open Sarvam Voice Agents</a> and create an agent from a voice template or open an existing agent.</li>
            <li>Commit a version and copy the agent ID from the agent menu.</li>
            <li>Copy the outbound connection ID and caller ID, then link the agent here.</li>
            <li>Add each selected capability in Sarvam as its track becomes available.</li>
          </ol>
        </Panel>
      </div>
      {agents.map((agent) => (
        <Panel key={agent.id} title={agent.name}>
          <p className="agent-id">{agent.sarvam_agent_id}</p>
          <StatusPill tone={agent.outbound_config ? "good" : "neutral"}>
            {agent.outbound_config ? "Outbound configured" : "Outbound setup needed"}
          </StatusPill>
          <form action={saveCapabilities} className="form-stack">
            <input type="hidden" name="agentId" value={agent.id} />
            {[...capabilities.values()].map(({ id }) => (
              <label key={id} className="check-row">
                <input type="checkbox" name="capabilities" value={id} defaultChecked={agent.capabilities[id]} />
                <span>{id === "keypad" ? "Keypad input" : id[0].toUpperCase() + id.slice(1)}</span>
                {installations.has(`${agent.id}:${id}`) ? <StatusPill tone="good">Installed on draft</StatusPill>
                  : agent.capabilities[id] && <StatusPill tone="neutral">Setup pending</StatusPill>}
              </label>
            ))}
            <Button variant="outline">Save capabilities</Button>
          </form>
          {connected && [...capabilities.values()]
            .filter(({ id, sarvam }) => agent.capabilities[id] && !installations.has(`${agent.id}:${id}`) && (sarvam.draftPatch || sarvam.tools.length))
            .map(({ id }) => (
              <form key={id} action={installCapability}>
                <input type="hidden" name="agentId" value={agent.id} />
                <input type="hidden" name="capabilityId" value={id} />
                <Button variant="outline">Install {id} in Sarvam</Button>
              </form>
            ))}
        </Panel>
      ))}
    </>
  );
}

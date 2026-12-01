/** Link agents in Canopy and track their Sarvam setup. */
import { listMcpAgents, type SarvamMcpAgent, type SarvamOAuthState } from "@canopy/sarvam";
import { capabilities } from "@canopy/core";
import { Input } from "@canopy/ui";
import { ArrowUpRight, ChevronDown, CircleCheck, PhoneOutgoing, TriangleAlert, Waves } from "lucide-react";
import { repository } from "../../../lib/canopy";
import { createAgentDraft, installCapability, linkAgent, saveCapabilities } from "../actions";
import { requireSupervisor } from "../../../lib/auth";
import { connectionExpiry, oauthKey, openConnection, sealConnection } from "../../../lib/sarvam-connect";
import { AgentDialog, AgentSubmit } from "./agent-controls";
import styles from "./agents.module.css";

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
  const draft = typeof query.draft === "string" ? query.draft : undefined;
  const availableCapabilities = [...capabilities.values()];
  const messages: Record<string, string> = {
    "mcp-config": "Set the server encryption key and public URL before connecting Sarvam.",
    "mcp-connect": "Could not connect to Sarvam. You can still link an agent manually.",
    "mcp-install": "Could not install the capability. Check its configuration in Sarvam before retrying.",
    "mcp-create": "Sarvam did not confirm the draft. Check the workspace before retrying.",
  };

  return (
    <>
      <header className={styles.header}>
        <div className={styles.heading}>
          <span className={styles.wave} aria-hidden="true"><Waves /></span>
          <h1>Agents</h1>
        </div>
        <div className={styles.actions}>
          <AgentDialog mode="setup">
            {connected ? (
              <div className={styles.setup}>
                <p className={styles.connection}><CircleCheck size={15} aria-hidden="true" />Connected to Sarvam</p>
                {remoteAgents.length > 0 && <>
                  <h3>Choose an agent to link</h3>
                  <ul className={styles.remoteList}>{remoteAgents.map((agent) => (
                    <li key={agent.app_id}>
                      <a href={`/agents?remote=${encodeURIComponent(agent.app_id)}`}>
                        {agent.app_name}<ArrowUpRight size={14} aria-hidden="true" />
                      </a>
                    </li>
                  ))}</ul>
                </>}
                <form action={createAgentDraft} className={styles.draftForm}>
                  <label>New draft name<Input name="name" maxLength={120} required /></label>
                  <AgentSubmit quiet pendingLabel="Creating draft…">Create a Sarvam draft</AgentSubmit>
                </form>
              </div>
            ) : (
              <form method="post" action="/api/sarvam/connect" className={styles.setup}>
                <p>Connect your workspace to browse Sarvam agents, create drafts, and install capabilities.</p>
                <button type="submit" className="button button-outline" disabled={!db || !key}>Connect Sarvam</button>
              </form>
            )}
            <ol className={styles.steps}>
              <li>Open or create an agent in <a href="https://indus.sarvam.ai/samvaad" target="_blank" rel="noreferrer">Sarvam Voice Agents <ArrowUpRight size={13} aria-hidden="true" /></a>.</li>
              <li>Commit a version and copy the Sarvam agent ID.</li>
              <li>Link the agent using its committed version, outbound connection ID, and caller ID.</li>
            </ol>
          </AgentDialog>
          <AgentDialog key={selected?.app_id ?? draft ?? "manual"} mode="link" disabled={!db} initiallyOpen={Boolean(selected || draft)}>
            <form action={linkAgent} className={styles.linkForm}>
              <label>Agent name<Input name="name" defaultValue={selected?.app_name} required maxLength={120} /></label>
              <label>Sarvam agent ID<Input name="agentId" defaultValue={selected?.app_id ?? draft} required maxLength={160} /></label>
              <div className={styles.fieldPair}>
                <label>Committed version<Input name="version" type="number" min="1" step="1" defaultValue={selected?.app_version} required /></label>
                <label>Caller ID<Input name="callerId" type="tel" placeholder="+91…"
                  pattern={"\\+[1-9][0-9]{6,14}"} title="Use an international number with a leading +." required /></label>
              </div>
              <label>Outbound connection ID<Input name="connectionId" required maxLength={160} /></label>
              <div className={styles.dialogActions}><AgentSubmit pendingLabel="Linking agent…">Link agent</AgentSubmit></div>
            </form>
          </AgentDialog>
        </div>
      </header>
      {!db && <p role="status">Connect the server to Supabase to manage agents.</p>}
      {typeof query.error === "string" && <p role="alert">{messages[query.error] ?? "Check the agent details and try again."}</p>}
      {sarvamUnavailable && <p role="status">Your Sarvam connection needs attention. Open Sarvam setup to reconnect.</p>}
      {typeof query.draft === "string" && <p role="status">Draft created. Open Sarvam to commit it before linking.</p>}
      {query.linked && <p role="status">Agent linked.</p>}
      {query.saved && <p role="status">Capability selection saved.</p>}
      {query.installed && <p role="status">Capability installed on the draft. Commit it in Sarvam before using it.</p>}
      {db && !agents.length && <p className={styles.empty}>No agents linked yet.</p>}
      <div className={styles.roster}>
        {agents.map((agent) => {
          const pending = connected ? availableCapabilities.filter(({ id, sarvam }) =>
            agent.capabilities[id] && !installations.has(`${agent.id}:${id}`) && (sarvam.draftPatch || sarvam.tools.length),
          ) : [];
          return <article key={agent.id} className={styles.agent} aria-labelledby={`agent-${agent.id}`}>
            <details name="agent-capabilities" className={styles.agentDetails}>
              <summary className={styles.agentHeader}>
                <span className={styles.agentName} id={`agent-${agent.id}`}>{agent.name}</span>
                <span className={styles.outbound} data-configured={Boolean(agent.outbound_config)}>
                  {agent.outbound_config ? <PhoneOutgoing size={14} aria-hidden="true" /> : <TriangleAlert size={14} aria-hidden="true" />}
                  {agent.outbound_config ? "Outbound configured" : "Outbound setup needed"}
                </span>
                <span className={styles.expand}>Capabilities <ChevronDown size={16} aria-hidden="true" /></span>
              </summary>
              <div className={styles.capabilityPanel}>
                <p className={styles.identifier}>Sarvam ID <code>{agent.sarvam_agent_id}</code></p>
                <form action={saveCapabilities} className={styles.capabilityForm}>
                  <input type="hidden" name="agentId" value={agent.id} />
                  <fieldset aria-label="Capabilities">
                    <div className={styles.checks}>
                      {availableCapabilities.map(({ id, sarvam }) => {
                        const installed = installations.has(`${agent.id}:${id}`);
                        const status = installed ? "Installed on draft"
                          : agent.capabilities[id] && (sarvam.draftPatch || sarvam.tools.length) ? "Setup pending" : null;
                        const label = id === "keypad" ? "Keypad input" : id[0].toUpperCase() + id.slice(1);
                        const controlId = `${agent.id}-${id}`;
                        return <label key={id} className={styles.check}>
                          <input type="checkbox" name="capabilities" value={id} defaultChecked={agent.capabilities[id]}
                            aria-labelledby={controlId} aria-describedby={status ? `${controlId}-status` : undefined} />
                          <span>
                            <span id={controlId}>{label}</span>
                            {status && <span className={styles.checkStatus} id={`${controlId}-status`}>{status}</span>}
                          </span>
                        </label>;
                      })}
                    </div>
                  </fieldset>
                  <div className={styles.save}><AgentSubmit quiet pendingLabel="Saving…">Save capabilities</AgentSubmit></div>
                </form>
                {pending.length > 0 && (
                  <details className={styles.install}>
                    <summary>Install capabilities in Sarvam</summary>
                    {pending.map(({ id }) => <form key={id} action={installCapability}>
                      <input type="hidden" name="agentId" value={agent.id} />
                      <input type="hidden" name="capabilityId" value={id} />
                      <AgentSubmit quiet pendingLabel="Installing…">Install {id}</AgentSubmit>
                    </form>)}
                  </details>
                )}
              </div>
            </details>
          </article>;
        })}
      </div>
    </>
  );
}

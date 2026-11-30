/** Shared tables for agent configuration, contacts, call evidence, and service access. */
import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const agents = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  sarvamAgentId: text("sarvam_agent_id").notNull().unique(),
  name: text("name").notNull(),
  capabilities: jsonb("capabilities").notNull().default({}),
  outboundConfig: jsonb("outbound_config"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const contacts = pgTable("contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  phoneNumber: text("phone_number").notNull().unique(),
  timeZone: text("time_zone"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const calls = pgTable("calls", {
  id: uuid("id").primaryKey().defaultRandom(),
  sarvamCallId: text("sarvam_call_id").notNull().unique(),
  sarvamInteractionId: text("sarvam_interaction_id"),
  agentId: uuid("agent_id").notNull().references(() => agents.id),
  contactId: uuid("contact_id").references(() => contacts.id),
  phoneNumber: text("phone_number").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(),
  outcome: text("outcome").notNull(),
  transcript: jsonb("transcript").notNull().default([]),
  variables: jsonb("variables").notNull().default({}),
  recordingUrl: text("recording_url"),
  gateDecision: jsonb("gate_decision"),
  audits: jsonb("audits").notNull().default([]),
  takeoverSegments: jsonb("takeover_segments").notNull().default([]),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("calls_agent_finished_idx").on(table.agentId, table.finishedAt),
  index("calls_contact_finished_idx").on(table.contactId, table.finishedAt),
]).enableRLS();

export const callEvents = pgTable("call_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  sarvamCallId: text("sarvam_call_id").notNull(),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull().default({}),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("call_events_call_time_idx").on(table.sarvamCallId, table.occurredAt),
]).enableRLS();

export const oauthTokens = pgTable("oauth_tokens", {
  provider: text("provider").primaryKey(),
  encryptedAccessToken: text("encrypted_access_token").notNull(),
  encryptedRefreshToken: text("encrypted_refresh_token"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
}).enableRLS();

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
}).enableRLS();

export { callbacks } from "./callbacks";
export { callAudits, complianceDecisions, contactSuppressions, dialLists } from "./compliance";

export { documents } from "./documents";

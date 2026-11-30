/** Keep pre-dial decisions, dial lists, and post-call reviews beside immutable calls. */
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { AuditFinding, CompliancePolicy, GateSource } from "@canopy/core";
import type { DialListResult, DialListStatus } from "../types";
import { agents, calls } from "./index";

export const complianceDecisions = pgTable("compliance_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentId: uuid("agent_id").notNull().references(() => agents.id),
  phoneNumber: text("phone_number").notNull(),
  callerId: text("caller_id").notNull(),
  registry: text("registry").notNull(),
  reserved: boolean("reserved").notNull(),
  source: text("source").$type<GateSource>().notNull(),
  allowed: boolean("allowed").notNull(),
  reason: text("reason").notNull(),
  timeZone: text("time_zone").notNull(),
  policy: jsonb("policy").$type<CompliancePolicy>().notNull(),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true }).notNull(),
}, (table) => [
  index("compliance_decisions_phone_time_idx").on(table.phoneNumber, table.evaluatedAt),
]).enableRLS();

export const callAudits = pgTable("call_audits", {
  callId: uuid("call_id").primaryKey().references(() => calls.id),
  version: integer("version").notNull(),
  optedOut: boolean("opted_out").notNull(),
  findings: jsonb("findings").$type<AuditFinding[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const contactSuppressions = pgTable("contact_suppressions", {
  phoneNumber: text("phone_number").primaryKey(),
  sourceCallId: uuid("source_call_id").notNull().references(() => calls.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const dialLists = pgTable("dial_lists", {
  id: uuid("id").primaryKey(),
  agentId: uuid("agent_id").notNull().references(() => agents.id),
  campaignId: text("campaign_id").notNull(),
  name: text("name").notNull(),
  status: text("status").$type<DialListStatus>().notNull().default("checking"),
  results: jsonb("results").$type<DialListResult[]>().notNull().default([]),
  cohortId: text("cohort_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

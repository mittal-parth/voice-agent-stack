/** Store one bill request per Sarvam interaction and track its extraction job. */
import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { BillFields, DocumentStatus } from "@canopy/core";

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  interactionId: text("interaction_id").notNull().unique(),
  status: text("status").$type<DocumentStatus>().notNull().default("awaiting_upload"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  providerJobId: text("provider_job_id"),
  fields: jsonb("fields").$type<BillFields>(),
  nextPollAt: timestamp("next_poll_at", { withTimezone: true }),
  claimId: uuid("claim_id"),
  claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
}, (table) => [
  check("documents_status_check", sql`${table.status} in ('awaiting_upload', 'queued', 'processing', 'ready', 'failed')`),
  index("documents_jobs_idx").on(table.nextPollAt).where(sql`${table.status} in ('queued', 'processing')`),
]).enableRLS();

/** Store one confirmed callback per immutable source call. */
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { CallbackStatus, ConfirmedCallback } from "@canopy/core";
import { calls } from "./index";

export const callbacks = pgTable("callbacks", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceCallId: uuid("source_call_id").notNull().unique().references(() => calls.id),
  phrase: text("phrase").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  reason: text("reason").notNull(),
  language: text("language").$type<ConfirmedCallback["language"]>().notNull(),
  status: text("status").$type<CallbackStatus>().notNull().default("queued"),
  statusDetail: text("status_detail"),
  attemptId: text("attempt_id"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
}, (table) => [
  index("callbacks_due_idx").on(table.scheduledAt).where(sql`${table.status} = 'queued'`),
  check("callbacks_status_check", sql`${table.status} in ('queued', 'dispatching', 'sent', 'blocked', 'needs_review')`),
  check("callbacks_language_check", sql`${table.language} in ('en', 'hi', 'hinglish')`),
]).enableRLS();

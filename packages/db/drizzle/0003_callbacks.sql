CREATE TABLE "callbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_call_id" uuid NOT NULL,
	"phrase" text NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"language" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"status_detail" text,
	"attempt_id" text,
	"claimed_at" timestamp with time zone,
	CONSTRAINT "callbacks_source_call_id_unique" UNIQUE("source_call_id"),
	CONSTRAINT "callbacks_status_check" CHECK ("callbacks"."status" in ('queued', 'dispatching', 'sent', 'blocked', 'needs_review')),
	CONSTRAINT "callbacks_language_check" CHECK ("callbacks"."language" in ('en', 'hi', 'hinglish'))
);
--> statement-breakpoint
ALTER TABLE "callbacks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "callbacks" ADD CONSTRAINT "callbacks_source_call_id_calls_id_fk" FOREIGN KEY ("source_call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "callbacks_due_idx" ON "callbacks" USING btree ("scheduled_at") WHERE "callbacks"."status" = 'queued';--> statement-breakpoint
REVOKE ALL ON TABLE public.callbacks FROM anon, authenticated, service_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.callbacks TO service_role;

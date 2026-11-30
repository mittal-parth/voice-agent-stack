CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"interaction_id" text NOT NULL,
	"status" text DEFAULT 'awaiting_upload' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"provider_job_id" text,
	"fields" jsonb,
	"next_poll_at" timestamp with time zone,
	"claim_id" uuid,
	"claim_expires_at" timestamp with time zone,
	CONSTRAINT "documents_interaction_id_unique" UNIQUE("interaction_id"),
	CONSTRAINT "documents_status_check" CHECK ("documents"."status" in ('awaiting_upload', 'queued', 'processing', 'ready', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "documents_jobs_idx" ON "documents" USING btree ("next_poll_at") WHERE "documents"."status" in ('queued', 'processing');
--> statement-breakpoint
REVOKE ALL ON TABLE public.documents FROM anon, authenticated, service_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.documents TO service_role;
--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('call-documents', 'call-documents', false, 4194304, ARRAY['image/jpeg', 'image/png'])
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;
END
$$;

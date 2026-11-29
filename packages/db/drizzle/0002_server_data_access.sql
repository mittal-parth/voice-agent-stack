ALTER TABLE "agents" ADD COLUMN "outbound_config" jsonb;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "sarvam_interaction_id" text;
--> statement-breakpoint
-- Restrict HTTP table access to Canopy's server-side Supabase client.
REVOKE ALL ON TABLE public.agents, public.calls, public.call_events FROM service_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.agents, public.call_events TO service_role;
--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE public.calls TO service_role;
--> statement-breakpoint
REVOKE ALL ON TABLE public.oauth_tokens FROM service_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.oauth_tokens TO service_role;
--> statement-breakpoint
REVOKE ALL ON TABLE public.settings FROM service_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.settings TO service_role;

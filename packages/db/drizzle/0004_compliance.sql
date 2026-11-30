CREATE TABLE "call_audits" (
	"call_id" uuid PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"opted_out" boolean NOT NULL,
	"findings" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "call_audits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "compliance_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"phone_number" text NOT NULL,
	"caller_id" text NOT NULL,
	"registry" text NOT NULL,
	"reserved" boolean NOT NULL,
	"source" text NOT NULL,
	"allowed" boolean NOT NULL,
	"reason" text NOT NULL,
	"time_zone" text NOT NULL,
	"policy" jsonb NOT NULL,
	"evaluated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compliance_decisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "contact_suppressions" (
	"phone_number" text PRIMARY KEY NOT NULL,
	"source_call_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contact_suppressions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "dial_lists" (
	"id" uuid PRIMARY KEY NOT NULL,
	"agent_id" uuid NOT NULL,
	"campaign_id" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'checking' NOT NULL,
	"results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cohort_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dial_lists" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "call_audits" ADD CONSTRAINT "call_audits_call_id_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_decisions" ADD CONSTRAINT "compliance_decisions_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_suppressions" ADD CONSTRAINT "contact_suppressions_source_call_id_calls_id_fk" FOREIGN KEY ("source_call_id") REFERENCES "public"."calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dial_lists" ADD CONSTRAINT "dial_lists_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "compliance_decisions_phone_time_idx" ON "compliance_decisions" USING btree ("phone_number","evaluated_at");--> statement-breakpoint
REVOKE ALL ON TABLE public.compliance_decisions, public.call_audits, public.contact_suppressions,
  public.dial_lists FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE public.compliance_decisions, public.call_audits, public.contact_suppressions TO service_role;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE public.dial_lists TO service_role;
--> statement-breakpoint
GRANT SELECT (phone_number, time_zone) ON TABLE public.contacts TO service_role;
--> statement-breakpoint
-- Serialize dispatch reservations and new opt-outs for each recipient.
CREATE FUNCTION public.record_compliance_decision(
  p_agent uuid, p_phone text, p_caller_id text, p_source text, p_at timestamptz, p_time_zone text,
  p_policy jsonb, p_registry text, p_allowed boolean, p_reason text, p_reserve boolean
) RETURNS TABLE(id uuid, allowed boolean, reason text)
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_phone, 0));
  IF EXISTS (SELECT 1 FROM public.contact_suppressions AS suppression WHERE suppression.phone_number = p_phone) THEN
    p_allowed := false;
    p_reason := 'Caller opted out of future calls';
  ELSIF p_allowed AND (
    SELECT count(*) FROM public.compliance_decisions AS decision
    WHERE decision.phone_number = p_phone AND decision.reserved
      AND decision.evaluated_at > p_at - interval '24 hours'
  ) >= (p_policy->>'maxAttemptsPerDay')::int THEN
    p_allowed := false;
    p_reason := 'Contact reached the rolling 24-hour attempt limit';
  END IF;

  RETURN QUERY
  INSERT INTO public.compliance_decisions AS decision (
    agent_id, phone_number, caller_id, source, evaluated_at, time_zone, policy, registry, allowed, reason, reserved
  ) VALUES (
    p_agent, p_phone, p_caller_id, p_source, p_at, p_time_zone, p_policy, p_registry,
    p_allowed, p_reason, p_allowed AND p_reserve
  ) RETURNING decision.id, decision.allowed, decision.reason;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_compliance_decision(uuid,text,text,text,timestamptz,text,jsonb,text,boolean,text,boolean)
  FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_compliance_decision(uuid,text,text,text,timestamptz,text,jsonb,text,boolean,text,boolean)
  TO service_role;
--> statement-breakpoint
-- Save review and suppression together. Replayed deliveries keep the original evidence.
CREATE FUNCTION public.record_call_audit(p_call uuid, p_version integer, p_opted_out boolean, p_findings jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  number text;
BEGIN
  SELECT phone_number INTO STRICT number FROM public.calls WHERE id = p_call;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(number, 0));
  INSERT INTO public.call_audits(call_id, version, opted_out, findings)
  VALUES (p_call, p_version, p_opted_out, p_findings) ON CONFLICT (call_id) DO NOTHING;
  IF FOUND AND p_opted_out THEN
    INSERT INTO public.contact_suppressions(phone_number, source_call_id)
    VALUES (number, p_call) ON CONFLICT (phone_number) DO NOTHING;
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_call_audit(uuid,integer,boolean,jsonb) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_call_audit(uuid,integer,boolean,jsonb) TO service_role;

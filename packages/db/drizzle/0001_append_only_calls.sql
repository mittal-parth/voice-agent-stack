-- Finished calls are evidence and must survive changes made outside the application.
CREATE FUNCTION public.reject_call_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Finished call records are immutable' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER calls_are_immutable
BEFORE UPDATE OR DELETE OR TRUNCATE ON public.calls
FOR EACH STATEMENT EXECUTE FUNCTION public.reject_call_mutation();
--> statement-breakpoint
-- The console uses its server-side database connection for these tables.
REVOKE ALL ON TABLE public.agents, public.contacts, public.calls,
  public.call_events, public.oauth_tokens, public.settings
FROM PUBLIC, anon, authenticated;

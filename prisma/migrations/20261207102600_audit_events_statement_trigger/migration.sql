-- Upgrade audit_events_immutable trigger to FOR EACH STATEMENT so any attempted
-- UPDATE or DELETE on audit_events is rejected immediately with ERRCODE 42501,
-- even when RLS hides rows from the caller.

DROP TRIGGER IF EXISTS "audit_events_immutable" ON "audit_events";

CREATE TRIGGER "audit_events_immutable"
BEFORE UPDATE OR DELETE ON "audit_events"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_audit_mutation();

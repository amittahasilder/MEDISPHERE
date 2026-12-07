-- Refine audit_events RLS policies so platform-level (tenant_id IS NULL) audit events
-- can be inserted and returned by authenticated SYSTEM / PLATFORM_ADMIN transactions
-- while keeping tenant-scoped audit events strictly isolated per organization.

DROP POLICY IF EXISTS "audit_events_select_policy" ON "audit_events";
DROP POLICY IF EXISTS "audit_events_insert_policy" ON "audit_events";

CREATE POLICY "audit_events_select_policy"
ON "audit_events"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      "tenant_id" IS NULL
      AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
    )
  )
);

CREATE POLICY "audit_events_insert_policy"
ON "audit_events"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      "tenant_id" IS NULL
      AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
    )
  )
);

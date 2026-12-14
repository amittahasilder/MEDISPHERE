-- =============================================================================
-- MediSphere STEP 07A Follow-up: Non-Recursive Family Group / Member FORCE RLS
-- Eliminates PostgreSQL 42P17 mutual policy recursion under FORCE RLS +
-- NOBYPASSRLS by establishing a strict one-way dependency:
--   `family_groups` (leaf) <- `family_members` (references `family_groups`).
-- =============================================================================

DROP POLICY IF EXISTS "family_groups_select_policy" ON "family_groups";
CREATE POLICY "family_groups_select_policy"
ON "family_groups" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "owner_user_id" = public.medisphere_current_actor_id()
  )
);

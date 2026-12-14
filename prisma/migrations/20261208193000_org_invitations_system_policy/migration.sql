-- Allow trusted SYSTEM / PLATFORM_ADMIN transactions (which enforce enterprise
-- seat capacity atomically inside acceptOrganizationInvitation) to claim
-- pending invitations and manage member roles without relaxing tenant isolation.

CREATE POLICY "organization_invitations_system_select_policy"
ON "organization_invitations"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
);

CREATE POLICY "organization_invitations_system_update_policy"
ON "organization_invitations"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
);

CREATE POLICY "organization_member_roles_system_delete_policy"
ON "organization_member_roles"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
);

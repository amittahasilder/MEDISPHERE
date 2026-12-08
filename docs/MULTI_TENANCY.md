# MediSphere Multi-Tenancy & PostgreSQL RLS Architecture

## 1. Tenant Anchor Model

Every verified healthcare organization (`organizations`) is anchored 1:1 via `tenant_workspace_id` to `tenant_workspaces(id)`. Organization-owned child records (`organization_branches`, `organization_members`, `organization_member_roles`, `organization_invitations`, `organization_settings`, `organization_verification_events`, `tenant_scoped_settings`, and tenant `audit_events`) carry `tenant_id` matching `organizations.tenant_workspace_id`.

Supported organization types: `HOSPITAL`, `CLINIC`, `DIAGNOSTIC_CENTER`, `MEDICAL_PRACTICE`, `HEALTHCARE_ORGANIZATION`, `CORPORATE_HEALTH`, and reserved `PHARMACY`.

Supported lifecycle states: `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `REJECTED`, `ARCHIVED`.

## 2. Active Workspace Switching Without Weakening Isolation

- A single human `User` may maintain independent personal patient/doctor capabilities alongside memberships in zero, one, or many organizations.
- `sessions.active_organization_id` and `sessions.active_branch_id` record the user's currently selected workspace (`GET/POST /api/account/workspaces`).
- Switching into an organization is rejected (`403`) unless PostgreSQL confirms an `ACTIVE` `OrganizationMember` belonging to an `ACTIVE` `Organization` (and matching any `assignedBranchId` branch lock).
- Revoking/suspending membership or suspending an organization clears active session selections and immediately invalidates all subsequent protected requests, even for existing cookie sessions.

## 3. PostgreSQL 19 `FORCE ROW LEVEL SECURITY` Scopes (`Zero BYPASSRLS`)

All runtime roles enforce `NOBYPASSRLS` and all multi-tenant tables enforce `ENABLE` + `FORCE ROW LEVEL SECURITY` with symmetric `USING` + `WITH CHECK` policies:

| Transaction Wrapper | `app.actor_scope` | Permitted RLS Access |
|---|---|---|
| `withTenantTransaction` | `ORGANIZATION_MEMBER`, `PATIENT`, `DOCTOR` | Strict `tenant_id = medisphere_current_tenant_id()` across tenant settings, branches, members, roles, invitations, org settings, and tenant audit logs. Zero cross-tenant visibility. |
| `withSelfMembershipLookupTransaction` | `SELF_MEMBERSHIP_LOOKUP` | Read-only discovery of the actor's **own** `organization_members` (`user_id = actor`) and metadata of joined organizations/branches without trusting any client `organizationId`. |
| `withSelfInvitationLookupTransaction` | `SELF_INVITATION_LOOKUP` | Narrow read/accept/reject access on `organization_invitations` ONLY where `lower(email) = lower(medisphere_current_actor_email())`, plus atomic membership creation upon `ACCEPTED` state. |
| `withPlatformSystemTransaction` | `PLATFORM_ADMIN`, `SYSTEM` | Controlled non-tenant system/compliance onboarding, lifecycle suspension, and audit dual-writes (`actor_user_id` required). |

## 4. Pooling & Rollback Safety

Every wrapper sets PostgreSQL GUCs using `set_config(key, value, true)` (`is_local = true`). PostgreSQL clears all transaction-local GUCs automatically on `COMMIT` or `ROLLBACK`, preventing tenant leakage across pooled connections (verified with `max: 1` pool reuse tests).

## 5. Clinical Isolation Boundary Notice

These policies enforce organization multi-tenancy isolation. They do **not** claim complete patient clinical data authorization before STEP 07 (Patients & Families) and STEP 10 (Clinical Records & Consent Grants).

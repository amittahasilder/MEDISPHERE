# MediSphere Authorization Architecture (STEP 05)

## 1. Deny-by-Default Multi-Layer Enforcement

Authorization in MediSphere operates across three strictly coordinated layers:

1. **Network Boundary (`src/proxy.ts`)**: Coarse cookie-presence redirects on `/account/*`, `/organization/*`, and `/admin/*`, `x-request-id` correlation, and `Cache-Control: no-store`. Never treated as sufficient authorization.
2. **Server-Side Authorization Engine (`src/platform/authz/`)**:
   - `resolveAuthenticatedActor()` validates the live database session row against PostgreSQL (`sessions` + `users` + active `platform_role_assignments` + `doctor_applications`), rejecting revoked/expired sessions immediately.
   - `requireActiveAccount()` and `requireVerifiedEmail()` deny suspended/deactivated or email-unverified accounts.
   - `requirePlatformPermission()` evaluates `PLATFORM_ROLE_PERMISSIONS` + MFA (`twoFactorEnabled && sessionMfaVerifiedAt !== null`) + optional `requireRecentAuthentication()`.
   - `requireOrganizationPermission()` + `resolveVerifiedOrganizationContext()` perform live `OrganizationMember` + `Organization` status verification via `withSelfMembershipLookupTransaction` and enforce `ORGANIZATION_ROLE_PERMISSIONS`, branch restrictions (`assignedBranchId`), MFA, and recent auth.
   - `withVerifiedOrganizationTransaction()` opens a PostgreSQL `FORCE ROW LEVEL SECURITY` tenant transaction (`withTenantTransaction`) and re-verifies active membership inside the transaction before mutating state.
3. **Database Enforcement (PostgreSQL 19 `FORCE ROW LEVEL SECURITY`)**:
   - Runtime database roles (`medisphere_dev_app`, `medisphere_test_app`) carry `NOBYPASSRLS` and no DDL privileges.
   - Every tenant-scoped organization table requires valid transaction-local `app.*` GUCs set via parameterized `set_config(..., true)`.

## 2. Trust Boundary Notice

- Client-supplied headers (`x-user-id`, `x-platform-role`, `x-org-role`, `x-organization-id`), cookies, and request bodies are **never** trusted as authorization claims.
- `Session.activeOrganizationId` and `Session.activeBranchId` are treated strictly as nullable workspace selections, revalidated against PostgreSQL on every request.
- PostgreSQL session GUCs (`app.actor_user_id`, `app.organization_id`, `app.actor_scope`, `app.actor_email`) are **not** independently authenticated identity claims; they are exclusively populated inside server-only transaction wrappers after authentication and authorization checks succeed.

## 3. ReBAC & Consent Policy Foundation (`src/platform/authz/rebac.ts`)

Typed interfaces prepare future STEP 07 (Patient & Family) and STEP 10 (Clinical Records & Consent Sharing) policies covering:
- `PatientOwnershipRelation`
- `GuardianRelation`
- `AuthorizedCaregiverRelation`
- `DoctorPatientCareRelation`
- `OrganizationBranchMembershipRelation`
- `ExplicitConsentGrant` (with expiration & revocation timestamps)

`evaluateClinicalRelationshipAccess()` defaults **all** unimplemented clinical record sharing to **DENIED**. Platform admin roles, organization membership, family membership alone, doctor verification alone, and subscription plans never confer unrestricted medical record access.

## 4. Commercial Entitlement Separation (`src/platform/authz/entitlement-hooks.ts`)

`CommercialEntitlementEvaluator` separates quantitative commercial capacity limits (staff seats, branch caps, AI usage quotas, analytics, branding, integrations, priority support) from security permissions and clinical authority. Paid billing enforcement arrives in STEP 06.

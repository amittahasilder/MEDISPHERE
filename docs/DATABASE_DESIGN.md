# MediSphere Database Design Specification

> See also [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md) for STEP 03 baseline details and the 3-category subscription schema blueprint scheduled for STEP 06.

## 1. Modular Prisma 7 Schema Layout (`prisma/schema/`)

- `00_base.prisma` — Generator (`prisma-client`, output `src/generated/prisma`) and `postgresql` datasource (`prisma.config.ts` credentials separated into `.env.prisma` / `.env.test.local`).
- `01_foundation.prisma` — `platform_metadata`, `tenant_workspaces`, `tenant_scoped_settings`, immutable `audit_events` (anchored 1:1 to `organizations`).
- `10_identity_auth.prisma` — `users`, `platform_role_assignments` (multi-role support), `sessions` (with nullable `active_organization_id` & `active_branch_id`), `accounts`, `verifications`, `two_factors`, `rate_limits`, `auth_rate_limit_buckets`, immutable `security_events`.
- `11_users_profiles.prisma` — `user_profiles`, `doctor_applications`, immutable `doctor_verification_events`, `organization_onboarding_requests` (linking 1:1 to `approved_organization_id`).
- `14_organizations_memberships.prisma` — `organizations`, `organization_branches`, `organization_members`, `organization_member_roles`, `organization_invitations` (partial unique index on `PENDING` invites per `(organization_id, lower(email))` + hashed SHA-256 `token_hash`), `organization_settings`, immutable `organization_verification_events`.

## 2. Versioned Migration History

1. `20261207102131_foundation_rls_baseline` — Core foundation tables, check constraints, GUC helpers, `FORCE ROW LEVEL SECURITY` on tenant tables, `audit_events` immutability trigger.
2. `20261207102400_audit_events_rls_scope` — Refined `audit_events` platform/tenant RLS insert & select scope.
3. `20261207102600_audit_events_statement_trigger` — Statement-level `audit_events_immutable` trigger (`ERRCODE 42501`).
4. `20261207110612_enterprise_auth_identity` — Better Auth identity tables, case-insensitive unique email index, `security_events` immutability trigger.
5. `20261207120000_enterprise_rbac_multi_tenant_orgs` — Organization & RBAC tables, doctor/org verification history immutability triggers, partial unique pending invitation index, `medisphere_current_actor_email()`, and `ENABLE` + `FORCE ROW LEVEL SECURITY` across `organizations`, `organization_branches`, `organization_members`, `organization_member_roles`, `organization_invitations`, `organization_settings`, and `organization_verification_events` (zero `BYPASSRLS`).

## 3. PostgreSQL Role & Isolation Guarantees

- Runtime roles (`medisphere_dev_app`, `medisphere_test_app`) enforce `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, `NOREPLICATION`, explicit `10s` `statement_timeout`, and no `_prisma_migrations` access.
- Migration roles (`medisphere_dev_migrator`, `medisphere_test_migrator`) are strictly excluded from `.env.local` runtime config.

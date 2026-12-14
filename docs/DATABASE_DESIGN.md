# MediSphere Database Design Specification

> See also [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md) for STEP 03 baseline details and the 3-category subscription schema blueprint scheduled for STEP 06.

## 1. Modular Prisma 7 Schema Layout (`prisma/schema/`)

- `00_base.prisma` — Generator (`prisma-client`, output `src/generated/prisma`) and `postgresql` datasource (`prisma.config.ts` credentials separated into `.env.prisma` / `.env.test.local`).
- `01_foundation.prisma` — `platform_metadata`, `tenant_workspaces`, `tenant_scoped_settings`, immutable `audit_events` (anchored 1:1 to `organizations`).
- `10_identity_auth.prisma` — `users`, `platform_role_assignments` (multi-role support), `sessions` (with nullable `active_organization_id` & `active_branch_id`), `accounts`, `verifications`, `two_factors`, `rate_limits`, `auth_rate_limit_buckets`, immutable `security_events`.
- `11_users_profiles.prisma` — `user_profiles`, `doctor_applications`, immutable `doctor_verification_events`, `organization_onboarding_requests` (linking 1:1 to `approved_organization_id`).
- `14_organizations_memberships.prisma` — `organizations`, `organization_branches`, `organization_members`, `organization_member_roles`, `organization_invitations` (partial unique index on `PENDING` invites per `(organization_id, lower(email))` + hashed SHA-256 `token_hash`), `organization_settings`, immutable `organization_verification_events`.
- `20_subscriptions_entitlements.prisma` (STEP 06A–06C) — `subscription_plans` (`PATIENT`, `DOCTOR`, `ENTERPRISE` with category-tier & owner-type `CHECK` constraints), immutable versioned `plan_prices` (`FREE`/`FIXED`/`CUSTOM_QUOTE` where `CUSTOM_QUOTE` requires `unit_amount_minor IS NULL`), commercial `plan_entitlements` (explicitly rejecting clinical/BMDC/admin keys and flagging `requires_contract_config`), `subscriptions` (dual `USER`/`ORGANIZATION` ownership & partial unique indexes preventing duplicate effective subscriptions per owner/category), append-only `subscription_lifecycle_events` (`ERRCODE 42501` trigger), `subscription_trial_history` (one trial per owner/category), `subscription_entitlement_overrides` (admin MFA-only overrides with expiration), `usage_meters` & append-only `usage_records` (owner + calendar-month keyed counters with idempotent `usage_records`), and `coupons` & `coupon_redemptions` (`RESERVED` -> `REDEEMED` immutable settlement records + `CUSTOM_QUOTE` non-zero check).
- `21_billing_ledger.prisma` (STEP 06D) — `billing_customers`, server-computed `invoices` (immutable once issued out of `DRAFT`), `invoice_line_items`, append-only `invoice_adjustments`, `payment_transactions` (partial unique `SUCCEEDED` index per invoice + sandbox/live isolation checks), append-only `payment_attempts` & `payment_event_records`, `refunds`, `ledger_accounts`, `ledger_journals` (deferred commit-time balance verification + immutability triggers), `ledger_entries` (positive `BigInt` minor BDT, stream isolation), and `idempotency_keys`.

## 2. Versioned Migration History

1. `20261207102131_foundation_rls_baseline` — Core foundation tables, check constraints, GUC helpers, `FORCE ROW LEVEL SECURITY` on tenant tables, `audit_events` immutability trigger.
2. `20261207102400_audit_events_rls_scope` — Refined `audit_events` platform/tenant RLS insert & select scope.
3. `20261207102600_audit_events_statement_trigger` — Statement-level `audit_events_immutable` trigger (`ERRCODE 42501`).
4. `20261207110612_enterprise_auth_identity` — Better Auth identity tables, case-insensitive unique email index, `security_events` immutability trigger.
5. `20261207120000_enterprise_rbac_multi_tenant_orgs` — Organization & RBAC tables, doctor/org verification history immutability triggers, partial unique pending invitation index, `medisphere_current_actor_email()`, and `ENABLE` + `FORCE ROW LEVEL SECURITY` across `organizations`, `organization_branches`, `organization_members`, `organization_member_roles`, `organization_invitations`, `organization_settings`, and `organization_verification_events` (zero `BYPASSRLS`).
6. `20261208140000_subscription_catalog_versioned_pricing` — Persistent 9-plan catalog tables (`subscription_plans`, `plan_prices`, `plan_entitlements`), `plan_prices_immutable_terms` trigger, `CUSTOM_QUOTE` non-zero check constraint, and `FORCE ROW LEVEL SECURITY`.
7. `20261208171500_subscription_lifecycle_rls` — `subscriptions`, `subscription_lifecycle_events`, and `subscription_trial_history` with ownership/category pairing constraints, dual effective partial unique indexes, trial anti-abuse unique indexes, `medisphere_validate_subscription_plan_integrity()` trigger, append-only `subscription_lifecycle_events_immutable` trigger, and `ENABLE` + `FORCE ROW LEVEL SECURITY`.
8. `20261208190000_entitlements_usage_metering_coupons_rls` — `plan_entitlements.requires_contract_config`, `subscription_entitlement_overrides`, `usage_meters`, append-only `usage_records` (`ERRCODE 42501` trigger), `coupons`, `coupon_redemptions` (immutable `REDEEMED` trigger & `CUSTOM_QUOTE` non-zero final amount constraint), partial unique concurrency/idempotency indexes, and `ENABLE` + `FORCE ROW LEVEL SECURITY`.
9. `20261208193000_org_invitations_system_policy` — Trusted `SYSTEM`/`PLATFORM_ADMIN` SELECT/UPDATE policies on `organization_invitations` and DELETE policy on `organization_member_roles` so `acceptOrganizationInvitation` enforces enterprise seat limits atomically under row locks without weakening tenant isolation.
10. `20261209102715_billing_invoices_ledger_sandbox_payments` — Complete STEP 06D billing & ledger foundation (`billing_customers`, `invoices`, `invoice_line_items`, `invoice_adjustments`, `payment_transactions`, `payment_attempts`, `payment_event_records`, `refunds`, `ledger_accounts`, `ledger_journals`, `ledger_entries`, `idempotency_keys`), deferred `DEFERRABLE INITIALLY DEFERRED` double-entry balance trigger (`medisphere_verify_ledger_journal_balanced`), immutable financial/ledger triggers (`ERRCODE 42501`), sandbox isolation constraints, and `ENABLE` + `FORCE ROW LEVEL SECURITY`.
11. `20261209110000_plan_prices_subscriber_history_rls` — Subscriber-scoped RLS `SELECT` policy on `plan_prices` allowing existing users/organizations to resolve their own grandfathered deactivated price versions while keeping public queries restricted to active prices.

## 3. Proposed Development Pricing & Quota Reconciliation (STEP 02 -> STEP 06C)

- Aligned `DEV_SUBSCRIPTION_CATALOG` (`src/modules/subscriptions/domain/catalog.ts`) from STEP 02 draft values to STEP 06A placeholder schedule (`PATIENT`: 0 / 29,900 / 59,900 paisa; `DOCTOR`: 0 / 99,900 / 199,900 paisa; `ENTERPRISE`: 299,900 / 799,900 paisa; Annual = 10x Monthly).
- Replaced the draft `ENTERPRISE_ENTERPRISE` numeric placeholder with `pricingMode = CUSTOM_QUOTE` (`unit_amount_minor = NULL`), enforced by PostgreSQL `CHECK` constraint so institutional enterprise pricing is never treated as zero-cost (`0`).
- Reconciled configurable development quotas via `src/modules/subscriptions/domain/dev-quotas.ts` seeded into PostgreSQL `plan_entitlements` (never hardcoded inside business evaluators): Patient AI monthly `10 / 100 / 500`, Doctor AI Copilot monthly `0 / 100 / 500`, Enterprise staff seats `5 / 25 / contract-configurable`, Enterprise branches `1 / 5 / contract-configurable` (`requiresContractConfig: true` fails closed unless explicitly configured via `subscription_entitlement_overrides`).

## 4. PostgreSQL Role & Isolation Guarantees

- Runtime roles (`medisphere_dev_app`, `medisphere_test_app`) enforce `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, `NOREPLICATION`, explicit `10s` `statement_timeout`, and no `_prisma_migrations` access.
- Migration roles (`medisphere_dev_migrator`, `medisphere_test_migrator`) are strictly excluded from `.env.local` runtime config.


## STEP 07A — Patient Subject Identity, Family, Guardian & Consent Foundation
- **Schema File:** `prisma/schema/30_patients_family.prisma`
- **Migrations:** `20261214092555_patients_family_guardian_consent_rls` (#12) and `20261214093500_fix_family_rls_non_recursive` (#13, one-way non-recursive `family_groups` ← `family_members` `FORCE RLS`) across `medisphere_dev` and `medisphere_test`.
- **Tables Added (all `ENABLE` + `FORCE ROW LEVEL SECURITY`, `0 BYPASSRLS`):** `patients`, `patient_emergency_contacts`, `patient_baseline_profiles`, `family_groups`, `family_members`, `family_invitations`, `guardian_relationships`, `caregiver_relationships`, `patient_consent_grants`, and append-only `patient_access_audit_events` (`ERRCODE 42501`).
- **Key DB Constraints:** `patients_minor_no_auth_credentials` (`GUARDIAN_MANAGED_MINOR` requires `user_id IS NULL AND age_zone = 'KIDS'`), `patients_dob_not_future`, non-recursive FORCE RLS excluding `PLATFORM_ADMIN` and `family_members` from private patient/baseline records.

- **STEP 07B Verification:** All 13 migrations preserved without schema changes; `family_groups` and `family_invitations` mutations use `SELECT ... FOR UPDATE` row locks for concurrency-safe commercial seat enforcement and single-use invitation acceptance.

- **STEP 07C Guardian & Adulthood Migration:** Applied migration #14 (`20261214102624_guardian_verification_disputes_adulthood_rls`) adding `ADDITIONAL_INFO_REQUIRED`, `REJECTED`, `SUSPENDED` to `GuardianVerificationStatus`, `AdulthoodTransitionStatus`, dispute columns + `guardian_relationships_dispute_consistent` CHECK, append-only `guardian_verification_events` (`ERRCODE 42501`), and upgraded `FORCE RLS` requiring `gr.is_disputed = false` and `age(CURRENT_DATE, date_of_birth) < INTERVAL '18 years'`.

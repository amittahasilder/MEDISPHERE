# MediSphere Database Architecture & Schema Specification

## 1. Core Database Standards

- **Engine:** PostgreSQL `19.0` (UTF-8, `SCRAM-SHA-256` authentication enforced).
- **ORM & Driver:** Prisma `7.10.1` (`prisma-client` generator + `@prisma/adapter-pg@7.10.1` + `pg@8.23.1`) configured via `prisma.config.ts` and modular `prisma/schema/` folder.
- **Primary Keys:** PostgreSQL native `UUID` (`@db.Uuid`, `gen_random_uuid()` or time-ordered UUIDv7 in future high-write tables) — never sequential integer IDs exposed externally.
- **Timestamps:** UTC `TIMESTAMPTZ` (`@db.Timestamptz(6)`) everywhere; Bangladesh operational scheduling and display apply `Asia/Dhaka` (`UTC+06:00`) at the domain/UI layer.
- **Currency:** Exact integer minor units (`BIGINT` BDT paisa, `1 BDT = 100 paisa`) paired with explicit ISO currency code (`CHAR(3)` default `'BDT'`). Floating-point types (`FLOAT`, `DOUBLE PRECISION`) are prohibited for money.
- **Migrations:** Strict versioned Prisma SQL migrations (`prisma/migrations/`), using an explicitly provisioned `medisphere_shadow` database so migration roles never require `CREATEDB`.

---

## 2. Database & Role Separation Model (Least Privilege)

MediSphere provisions **3 isolated databases** and **4 dedicated roles**, never accessing or modifying unrelated databases on the host:

| Database | Owner / Migration Role | Runtime Role | PUBLIC Access | Purpose |
|---|---|---|---|---|
| `medisphere_dev` | `medisphere_dev_migrator` | `medisphere_dev_app` | Revoked | Local development database |
| `medisphere_shadow` | `medisphere_dev_migrator` | None | Revoked | Dedicated Prisma shadow DB for migration diffing |
| `medisphere_test` | `medisphere_test_migrator` | `medisphere_test_app` | Revoked | Isolated automated integration test database |

### Role Privilege Matrix

| Attribute / Privilege | `*_migrator` Roles | `*_app` Runtime Roles |
|---|---|---|
| `SUPERUSER` | `false` | `false` |
| `CREATEDB` | `false` | `false` |
| `CREATEROLE` | `false` | `false` |
| `BYPASSRLS` | `false` | `false` |
| `REPLICATION` | `false` | `false` |
| Auth Method | `scram-sha-256` | `scram-sha-256` |
| Schema Ownership / DDL | Owns MediSphere DB & `public` schema | **Denied** (`USAGE` only, `CREATE` revoked) |
| Table DML (`SELECT/INSERT/UPDATE/DELETE`) | Full (migration only) | Granted on MediSphere tables, constrained by `FORCE RLS` |
| Statement Timeout | `60s` | `10s` (plus `lock_timeout = 5s`, `idle_in_transaction_session_timeout = 30s`) |

### Environment File Isolation

- `.env.local` (loaded by Next.js runtime): contains ONLY `DATABASE_URL` (`medisphere_dev_app`) and runtime config. **Zero migration credentials.**
- `.env.prisma` (loaded explicitly ONLY by `prisma.config.ts`): contains `DIRECT_DATABASE_URL` (`medisphere_dev_migrator` on `medisphere_dev`) and `SHADOW_DATABASE_URL` (`medisphere_dev_migrator` on `medisphere_shadow`).
- `.env.test.local` (loaded explicitly ONLY by integration tests & `prisma:migrate:test`): contains `TEST_DATABASE_URL` (`medisphere_test_app`) and `TEST_DIRECT_DATABASE_URL` (`medisphere_test_migrator`).

---

## 3. STEP 03 Baseline Schema (Implemented Now)

To prevent premature lock-in to an unselected auth library (STEP 04) or speculative clinical/billing tables requiring destructive migrations, STEP 03 deploys only the essential non-speculative foundation in `prisma/schema/01_foundation.prisma`:

1. **`platform_metadata`** (`key VARCHAR(120) PK`, `value TEXT`, `updated_at TIMESTAMPTZ`): Non-sensitive schema/platform state metadata.
2. **`tenant_workspaces`** (`id UUID PK`, `slug VARCHAR(120) UNIQUE`, `display_name VARCHAR(200)`, `status`, `created_at`, `updated_at`): Foundational multi-tenant boundary anchor protected by `FORCE ROW LEVEL SECURITY`.
3. **`tenant_scoped_settings`** (`id UUID PK`, `tenant_id UUID FK -> tenant_workspaces(id)`, `setting_key`, `setting_value JSONB`, `created_by_user_id UUID`, `updated_by_user_id UUID`, `created_at`, `updated_at`, `UNIQUE(tenant_id, setting_key)`): Permanent tenant-owned configuration table proving strict read/write RLS isolation.
4. **`audit_events`** (`id UUID PK`, `category`, `action`, `actor_user_id UUID?`, `actor_scope`, `tenant_id UUID? FK`, `target_type`, `target_id`, `request_id`, `metadata JSONB?`, `occurred_at TIMESTAMPTZ`): Append-only immutable audit log protected by a PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`medisphere_reject_audit_mutation()`) AND `FORCE ROW LEVEL SECURITY`.

---

## 4. Seventeen Documented Domain Schema Boundaries

All 17 modular boundaries are organized under `prisma/schema/` and activated incrementally across STEP 04–STEP 08:

| # | Schema Boundary | Planned Core Tables | Ownership Boundary | Key Constraints & Indexes | Activation |
|---|---|---|---|---|---|
| 1 | **Identity & Authentication** | `sessions`, `accounts`, `verifications`, `mfa_factors` | User identity (`user_id`) | Unique session token hash, FK cascade on revocation, `(user_id, expires_at)` index | STEP 04 |
| 2 | **Users & Profiles** | `users`, `user_preferences` | Global human identity (`users.id`) | Unique normalized email & BD E.164 phone, soft-status enum, locale (`bn-BD`/`en-BD`) | STEP 04 |
| 3 | **Patients & Families** | `patient_profiles`, `family_groups`, `family_members` | `user_id` / `family_group_id` | 1:1 `user_id -> patient_profiles`, unique `(family_group_id, member_user_id)`, seat cap check | STEP 04/06 |
| 4 | **Doctors & Verification** | `doctor_profiles`, `doctor_credentials`, `doctor_chambers` | `user_id` + compliance audit | Unique `bmdc_reg_number`, `verification_status` isolated from subscriptions, verified-by FK | STEP 04 |
| 5 | **Organizations & Memberships** | `organizations`, `organization_branches`, `organization_members`, `organization_invitations` | `tenant_workspace_id` / `organization_id` | 1:1 link to `tenant_workspaces`, unique `(organization_id, user_id)`, RLS on `organization_id` | STEP 04 |
| 6 | **Subscriptions & Entitlements** | `subscription_plans`, `plan_prices`, `plan_entitlements`, `subscriptions`, `subscription_entitlement_overrides`, `coupons`, `coupon_redemptions`, `usage_meters`, `usage_records` | Dual owner: `(owner_type, owner_id)` | Partial unique active subscription per `(owner_type, owner_id, category)` (detailed in Section 5) | STEP 05 |
| 7 | **Payments & Invoices** | `invoices`, `invoice_line_items`, `payment_transactions`, `consultation_orders`, `refunds`, `webhook_events` | Owner (`user_id` or `organization_id`) + `financial_stream` | Unique `idempotency_key`, unique `(provider, provider_event_id)` webhook inbox, `BIGINT` paisa check `>= 0` | STEP 05 |
| 8 | **Financial Ledger** | `ledger_accounts`, `ledger_journals`, `ledger_entries`, `commission_entries`, `settlement_batches`, `settlement_lines` | Separated streams (zero commingling) | Append-only trigger (no UPDATE/DELETE), zero-sum debit=credit constraint per journal, `BIGINT` paisa | STEP 05 |
| 9 | **Appointments** | `doctor_availability_slots`, `appointments` | `patient_profile_id`, `doctor_profile_id`, nullable `organization_id` | Exclusion / unique active slot constraint (`doctor_profile_id`, `starts_at`), UTC timestamps | STEP 06 |
| 10 | **Consultations** | `consultations`, `consultation_notes` | Linked `appointment_id` + care participants | 1:1/1:N to `appointments`, gated by `LIVE_MEDICAL_SERVICES_ENABLED=false`, RLS + care-link check | STEP 06+ |
| 11 | **Medical Records** | `clinical_records`, `clinical_record_exports` | `patient_profile_id` (patient-owned!) + nullable `origin_organization_id` | Patient self-access NEVER gated by subscription; RLS + ReBAC consent; every read audited | STEP 06+ |
| 12 | **Prescriptions** | `prescriptions`, `prescription_items` | `consultation_id` + `patient_profile_id` + verified `doctor_profile_id` | Requires verified doctor credential; immutable once signed (supersede via amendment record) | STEP 06+ |
| 13 | **Consent & Record Access Grants** | `care_relationships`, `record_access_grants`, `guardian_authorities` | `patient_profile_id` grantor -> `grantee_user_id` / `organization_id` | Time-bounded `(starts_at, expires_at)`, explicit `revoked_at`, scope enum, audited grants | STEP 06 |
| 14 | **AI Governance** | `ai_interaction_logs`, `ai_safety_evaluations`, `feature_flags` | Platform compliance scope | Hard-gated off (`CLINICAL_AI_ENABLED=false`), synthetic-only eval tagging, zero raw PHI prompts | STEP 08 |
| 15 | **Notifications** | `notification_outbox`, `notification_delivery_logs` | `recipient_user_id` + nullable `organization_id` | Idempotent `dedupe_key`, `(status, scheduled_for)` partial index for worker polling, no PHI in body | STEP 06 |
| 16 | **Audit & Security Events** | `audit_events` (active in STEP 03), `security_events` | Immutable platform + tenant scope | Append-only DB trigger, indexed by `(tenant_id, occurred_at)`, `(actor_user_id, occurred_at)`, `request_id` | STEP 03/04 |
| 17 | **External Integrations** | `integration_connections`, `integration_sync_jobs` | `organization_id` or platform scope | Encrypted credential envelope references, `(provider, status)` index, idempotent sync cursors | STEP 08 |

---

## 5. Subscription & Entitlement Database Design (TASK 06)

Preserves all **nine approved commercial plan identifiers** in one centralized billing and entitlement engine:

- **`PATIENT`:** `FREE`, `PLUS`, `PREMIUM_FAMILY`
- **`DOCTOR`:** `FREE`, `PRO`, `ELITE`
- **`ENTERPRISE`:** `STARTER`, `BUSINESS`, `ENTERPRISE`

### Planned Core Tables (`20_subscriptions_entitlements.prisma`, Activated in STEP 05)

1. **`subscription_plans`**
   - `id UUID PK`, `code VARCHAR(60) UNIQUE` (e.g., `PATIENT_FREE`, `DOCTOR_ELITE`, `ENTERPRISE_BUSINESS`), `category` enum (`PATIENT | DOCTOR | ENTERPRISE`), `tier_code` enum (`FREE | PLUS | PREMIUM_FAMILY | PRO | ELITE | STARTER | BUSINESS | ENTERPRISE`), `display_name`, `allowed_owner_type` (`USER | ORGANIZATION`), `trial_eligible BOOLEAN`, `default_trial_days INT`, `is_active BOOLEAN`, `created_at`, `updated_at`.
   - Constraint: `UNIQUE(category, tier_code)`.
2. **`plan_prices`** (Versioned Commercial Pricing)
   - `id UUID PK`, `plan_id UUID FK -> subscription_plans(id)`, `billing_interval` (`MONTHLY | ANNUAL`), `currency CHAR(3) DEFAULT 'BDT'`, `unit_amount_minor BIGINT CHECK (unit_amount_minor >= 0)`, `version INT`, `is_dev_placeholder BOOLEAN DEFAULT true`, `effective_from TIMESTAMPTZ`, `effective_to TIMESTAMPTZ?`, `is_active BOOLEAN`.
   - Allows price revisions without mutating existing grandfathered subscriptions; unique `(plan_id, billing_interval, currency, version)`.
3. **`plan_entitlements`** & **`subscription_entitlement_overrides`**
   - `plan_entitlements`: `id UUID PK`, `plan_id UUID FK`, `entitlement_key VARCHAR(80)` (strictly commercial keys — NEVER clinical verification or record-access privileges), `value_type` (`BOOLEAN | INTEGER | UNLIMITED`), `bool_value BOOLEAN?`, `int_limit INT?`. Unique `(plan_id, entitlement_key)`.
   - `subscription_entitlement_overrides`: custom enterprise/support quota adjustments linked to `subscription_id`, `granted_by_admin_id`, `reason`, `expires_at`, fully audited.
4. **`subscriptions`** (Dual Ownership & Full Lifecycle)
   - `id UUID PK`, `owner_type` (`USER | ORGANIZATION`), `owner_user_id UUID?`, `owner_organization_id UUID?`, `category` (`PATIENT | DOCTOR | ENTERPRISE`), `plan_price_id UUID FK -> plan_prices(id)`, `pending_plan_price_id UUID? FK` (for scheduled period-end downgrades), `status` (`INCOMPLETE | TRIALING | ACTIVE | PAST_DUE | CANCELED | EXPIRED`), `billing_interval` (`MONTHLY | ANNUAL`), `current_period_start TIMESTAMPTZ`, `current_period_end TIMESTAMPTZ`, `trial_starts_at TIMESTAMPTZ?`, `trial_ends_at TIMESTAMPTZ?`, `cancel_at_period_end BOOLEAN DEFAULT false`, `canceled_at TIMESTAMPTZ?`, `cancellation_reason TEXT?`, `expires_at TIMESTAMPTZ?`, `created_at`, `updated_at`.
   - **Ownership Integrity Constraint:** `CHECK ((owner_type = 'USER' AND owner_user_id IS NOT NULL AND owner_organization_id IS NULL) OR (owner_type = 'ORGANIZATION' AND owner_organization_id IS NOT NULL AND owner_user_id IS NULL))`.
   - **Co-Existence Partial Unique Index:**
     - `UNIQUE (owner_user_id, category) WHERE owner_type = 'USER' AND status IN ('INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE')`
     - `UNIQUE (owner_organization_id, category) WHERE owner_type = 'ORGANIZATION' AND status IN ('INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE')`
     - Guarantees a single user can independently hold a `PATIENT` plan and a `DOCTOR` plan while belonging to an `ORGANIZATION` holding an `ENTERPRISE` plan.
5. **`coupons`** & **`coupon_redemptions`**
   - `coupons`: `code CITEXT/VARCHAR UNIQUE`, `discount_type` (`PERCENT_BPS | FIXED_MINOR`), `discount_value BIGINT`, `applicable_categories`, `max_redemptions`, `max_per_owner`, `valid_from`, `valid_until`, `is_active`.
   - `coupon_redemptions`: idempotent link between `coupon_id`, `subscription_id`, `invoice_id`, `discount_applied_minor BIGINT`, `redeemed_at`.
6. **`usage_meters`** & **`usage_records`**
   - `usage_meters`: per-subscription period counters (`subscription_id`, `metric_key`, `period_start`, `period_end`, `used_quantity BIGINT`, `limit_quantity BIGINT?`).
   - `usage_records`: idempotent append-only usage events (`idempotency_key UNIQUE`, `delta BIGINT`, `recorded_at`).

### Non-Overridable Safety & Privilege Separation Rules
- Subscriptions can **never** grant BMDC doctor verification, clinical prescribing/diagnosis privileges, or unauthorized clinical record access.
- Subscription expiration (`EXPIRED`, `PAST_DUE`, `CANCELED`, `FREE`) can **never** block essential safety features or a patient's lawful access/export of their own medical records.

---

## 6. Multi-Tenant RLS Security Architecture & Scope Disclaimer

1. `withTenantTransaction()` validates server-derived `actorUserId` (UUID), `organizationId` (UUID), `actorScope` (excluding `ANONYMOUS`), and `requestId` using Zod before opening a Prisma transaction.
2. Inside the transaction, it calls strictly parameterized `set_config('app.actor_user_id', $1, true)` and `set_config('app.organization_id', $2, true)` (`is_local = true` — transaction-scoped only, cleared automatically on `COMMIT` or `ROLLBACK` so pooled connections never carry tenant context across requests).
3. All tenant-scoped tables enable **`ENABLE ROW LEVEL SECURITY`** and **`FORCE ROW LEVEL SECURITY`** with explicit `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies (`USING` + `WITH CHECK`), backed by `NOBYPASSRLS` runtime roles.
4. **Scope Disclaimer:** STEP 03 RLS policies verify organization-level tenant isolation and missing-context fail-closed denial. They do **not** represent complete production clinical authorization—future clinical tables will enforce application-level identity verification, doctor credential verification, active care relationships, legal guardian authority, and explicit patient consent grants alongside database RLS.

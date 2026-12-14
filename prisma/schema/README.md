# MediSphere Modular Prisma Schema Organization

Prisma `7.10.1` loads all `*.prisma` files recursively from `prisma/schema/` (configured via `prisma.config.ts`).

## Active Files in STEP 06A (Foundation + Auth + RBAC/ReBAC + Orgs + Subscription Catalog)

- `00_base.prisma` — Generator (`prisma-client`, output `src/generated/prisma`) and PostgreSQL datasource declaration.
- `01_foundation.prisma` — Minimal non-speculative baseline (`platform_metadata`, `tenant_workspaces`, `tenant_scoped_settings`, `audit_events`).
- `10_identity_auth.prisma` — Better Auth `1.7.30` compatible identity, multi-role `platform_role_assignments`, revocable database sessions (`mfa_verified_at`, `active_organization_id`, `active_branch_id`), accounts, verifications, two-factor MFA, persistent database rate limits, and append-only `security_events`.
- `11_users_profiles.prisma` — User preferences (`EN_BD` / `BN_BD`), doctor credential verification (`doctor_applications`, append-only `doctor_verification_events`), and extended `organization_onboarding_requests`.
- `14_organizations_memberships.prisma` — Multi-tenant `organizations` (anchored 1:1 to `tenant_workspaces`), `organization_branches`, `organization_members`, `organization_member_roles`, `organization_invitations`, `organization_settings`, and append-only `organization_verification_events` — all organization-scoped tables protected by `ENABLE` + `FORCE ROW LEVEL SECURITY`.
- `20_subscriptions_entitlements.prisma` — Persistent 3-category subscription catalog foundation (`subscription_plans`, immutable versioned `plan_prices`, commercial `plan_entitlements`) with BDT minor-unit accounting and PostgreSQL `FORCE ROW LEVEL SECURITY`.

## Planned 17 Domain Schema Boundaries (Activated Incrementally)

| # | Planned File | Schema Boundary | Target Milestone |
|---|---|---|---|
| 1 | `10_identity_auth.prisma` | Identity & authentication (sessions, accounts, MFA, verifications) | STEP 04 (after auth library selection) |
| 2 | `11_users_profiles.prisma` | Users & preferences (`bn-BD`/`en-BD`, contact verification) | STEP 04 |
| 3 | `12_patients_families.prisma` | Patients & Premium Family workspaces | STEP 04 / 06 |
| 4 | `13_doctors_verification.prisma` | Doctors, specialties, chambers & BMDC credential verification | STEP 04 |
| 5 | `14_organizations_memberships.prisma` | Organizations, branches, role-based memberships & invitations | STEP 04 |
| 6 | `20_subscriptions_entitlements.prisma` | 3-category plans (`PATIENT`, `DOCTOR`, `ENTERPRISE`), versioned prices, entitlements, quotas, coupons, lifecycle | STEP 05 |
| 7 | `21_payments_invoices.prisma` | Invoices, line items, consultation orders, refunds, payment attempts, webhooks | STEP 05 |
| 8 | `22_financial_ledger.prisma` | Append-only double-entry BDT paisa ledger, commissions & provider settlements | STEP 05 |
| 9 | `30_appointments.prisma` | `Asia/Dhaka` scheduling slots, bookings & cancellation records | STEP 06 |
| 10 | `31_consultations.prisma` | Clinical encounter sessions & non-live synthetic workflow state | STEP 06+ (gated) |
| 11 | `32_medical_records.prisma` | Synthetic medical records & lawful patient export snapshots | STEP 06+ (gated) |
| 12 | `33_prescriptions.prisma` | Structured prescriptions & medication safety notices | STEP 06+ (gated) |
| 13 | `34_consent_access_grants.prisma` | Care relationships, guardian authority & time-bounded patient consent grants | STEP 06 |
| 14 | `40_ai_governance.prisma` | AI interaction audit logs, safety eval records & compliance gates | STEP 08 (hard-disabled) |
| 15 | `41_notifications.prisma` | PostgreSQL transactional outbox & delivery logs | STEP 06 |
| 16 | `01_foundation.prisma` + `42_security_events.prisma` | Immutable `audit_events` (active in STEP 03) + `security_events` | STEP 03 / STEP 04 |
| 17 | `50_external_integrations.prisma` | HL7 FHIR, diagnostic lab, pharmacy & DGHS/SHR integration connections | STEP 08 |

Full relational specifications, ownership boundaries, constraints, indexes, and subscription schema designs are documented in [docs/DATABASE_ARCHITECTURE.md](../../docs/DATABASE_ARCHITECTURE.md).

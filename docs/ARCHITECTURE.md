# MediSphere Architecture Specification

## 1. Architectural Style: Modular Monolith

MediSphere is structured as a **single deployable modular monolith** built on Next.js 16 App Router and PostgreSQL 19. Domain boundaries are strictly separated inside `src/modules/` and enforced by ESLint (`no-restricted-imports` preventing cross-module deep imports outside `@/modules/<module>`).

```text
src/
├── proxy.ts            # Next.js 16 Node-runtime network boundary (request ID, API no-store)
├── app/                # Thin HTTP & SSR presentation shell (Route Handlers + pages)
├── components/         # Shared UI primitives (strictly prohibited from importing server secrets/DB)
├── lib/                # Pure shared utilities (Dhaka timezone, class merging)
├── types/              # Branded domain IDs, roles, shared contracts
├── platform/           # Cross-cutting infrastructure & global invariants
│   ├── config/         # Zod-validated server env (`server-only`) & public env
│   ├── db/             # Lazy Prisma 7 + `@prisma/adapter-pg` factory & RLS context contract
│   ├── errors/         # Typed AppError hierarchy & sanitized JSON error envelopes
│   ├── feature-flags/  # Dual-key fail-closed kill switches
│   ├── logging/        # Pino structured JSON logging with secret/PHI redaction
│   ├── money/          # Exact BigInt BDT paisa integer arithmetic & ledger balance checker
│   ├── authz/          # RBAC + ReBAC policy contracts
│   └── audit/          # Append-only audit event contracts
└── modules/            # 14 isolated business domains
```

---

## 2. Fourteen Domain Module Boundaries

| Module | Directory | Responsibility | STEP 02 State |
|---|---|---|---|
| Authentication | `src/modules/auth` | Self-hosted sessions, MFA, OTP verification | Boundary contract |
| Users | `src/modules/users` | Global human identity, `bn-BD`/`en-BD` preferences | Boundary contract |
| Patients | `src/modules/patients` | Patient profiles, emergency contacts, family groups | Boundary contract |
| Doctors | `src/modules/doctors` | Doctor profiles, specialties, BMDC credential verification (`verification_events`) | Verification workflow implemented |
| Organizations | `src/modules/organizations` | Multi-tenant clinics, hospitals, branches, seats, invitations, onboarding, workspace switch | Multi-tenant RBAC + RLS implemented |
| Subscriptions | `src/modules/subscriptions` | 3-category catalog, lifecycle, coupons, quotas, safety-floor entitlements | Domain model + STEP 06 hooks |
| Billing | `src/modules/billing` | Separated accounting streams, double-entry ledger, payment adapter interface | Domain model + contracts |
| Appointments | `src/modules/appointments` | `Asia/Dhaka` scheduling, booking, cancellation policies | Boundary contract |
| Clinical Records | `src/modules/clinical-records` | Consent-gated records, lawful patient self-access/export | Denied by ReBAC foundation |
| Consultations | `src/modules/consultations` | In-person / telehealth encounters | Gated off (`LIVE_MEDICAL_SERVICES_ENABLED=false`) |
| AI Services | `src/modules/ai` | Future AI workflows & safety evaluations | Gated off (`CLINICAL_AI_ENABLED=false`) |
| Notifications | `src/modules/notifications` | PostgreSQL transactional outbox (email, Bangladesh SMS) | Boundary contract |
| Administration | `src/modules/admin` | Platform multi-role assignments, compliance queues, immutable audit inspection | RBAC + MFA audit implemented |
| Healthcare Integrations | `src/modules/integrations` | Future HL7 FHIR, diagnostic labs, pharmacies, DGHS/SHR | Boundary contract |

---

## 3. Three-Category Subscription & Entitlement Architecture

One centralized engine supports three independent subscription categories without collisions:

1. **`PATIENT` (`USER` owner):** `FREE`, `PLUS`, `PREMIUM_FAMILY` (with linked family workspace capacity)
2. **`DOCTOR` (`USER` owner):** `FREE`, `PRO`, `ELITE`
3. **`ENTERPRISE` (`ORGANIZATION` owner):** `STARTER`, `BUSINESS`, `ENTERPRISE`

### Design Invariants

- **Co-existence:** A single user can independently hold a `PATIENT` plan and a `DOCTOR` plan while belonging to an `ORGANIZATION` holding an `ENTERPRISE` plan (enforced in STEP 03 via partial unique index on `(owner_type, owner_id, plan_category)` for active/trialing/past-due states).
- **Configurable Dev Pricing:** Initial BDT paisa amounts are flagged `isDevPlaceholderPrice: true` and will be backed by versioned `plan_prices` rows in PostgreSQL so existing subscribers are safely grandfathered.
- **Zero Clinical Privilege Coupling:** `CommercialEntitlementKey` strictly excludes BMDC verification, prescribing authority, clinical diagnosis privileges, unauthorized record access, and admin privileges.
- **Unblockable Safety & Lawful Access Floor:** `ALWAYS_ALLOWED_SAFETY_CAPABILITIES` ensures emergency guidance, critical clinical safety alerts, account security, and lawful access/export of a patient's own medical records remain permitted regardless of subscription expiration.

---

## 4. Separated Financial Accounting Architecture

All money math uses exact `bigint` BDT minor units (`1 BDT = 100 paisa`) via `src/platform/money/index.ts`. Five financial streams are structurally isolated via distinct entities and double-entry ledger accounts (`assertBalancedLedgerJournal`):

1. **Platform Subscriptions** (`PLATFORM_SUBSCRIPTION`)
2. **Consultation Fees** (`CONSULTATION_FEE` — held in clearing/escrow liability, never booked as platform revenue)
3. **Platform Commissions** (`PLATFORM_COMMISSION`)
4. **Refunds** (`REFUND` — explicit reversing entries linked to original invoice/order)
5. **Provider Settlements** (`PROVIDER_SETTLEMENT` — net payable to doctors/organizations after commission & refund adjustments)

Future payment providers (`BKASH`, `SSLCOMMERZ`) plug into the `PaymentProviderAdapter` contract (`src/modules/billing/providers/adapter.ts`) and remain hard-disabled until verified merchant credentials, authorization, and integration tests pass.

---

## 5. Multi-Tenant & Database Foundation (Prisma 7 + PostgreSQL 19)

- **Prisma 7 Architecture:** Uses `prisma.config.ts` loading migration credentials strictly from `.env.prisma` (`DIRECT_DATABASE_URL` + `SHADOW_DATABASE_URL`, or `.env.test.local` for test migrations), modular multi-file schema folder (`prisma/schema/`), explicit generated client output (`src/generated/prisma`, gitignored), and the native PostgreSQL driver adapter (`@prisma/adapter-pg@7.10.1` + `pg@8.23.1`) configured with explicit pool bounds (`DB_POOL_MAX`), connection timeouts, and server/client `statement_timeout`.
- **Credential Separation:** Next.js runtime loads `.env.local` (`DATABASE_URL` -> least-privilege `medisphere_dev_app`, DML-only, `NOBYPASSRLS`) and never receives migration credentials.
- **PostgreSQL RLS & Parameterized Transactions:** `src/platform/db/tenant-context.ts` validates server-derived actor/tenant context via Zod and sets strictly parameterized transaction-local GUCs (`set_config(..., true)`) backed by `ENABLE` + `FORCE ROW LEVEL SECURITY` policies and `NOBYPASSRLS` runtime roles.
- **Compatibility & Security Decisions Verified from Official npm Metadata:**
  - `prisma` pinned to `7.10.1` GA (avoiding npm's `latest` tag `8.0.0-rc.40` release candidate).
  - Narrow npm override pins `@prisma/config > effect` to `3.22.6`, remediating `GHSA-7589-6fvf-x4pw` (`0 vulnerabilities` on both `npm.cmd audit` and `npm.cmd audit --omit=dev`).
  - `eslint` pinned to `9.39.5` because `eslint-config-next@16.5.0` transitively uses `eslint-plugin-react@7.37.5` and `eslint-plugin-import@2.32.0`, which peer-depend on ESLint `<=9`.
  - `typescript` pinned to `5.9.3` to satisfy `eslint-config-next@16.5.0` (`typescript <6.1.0`) and `@prisma/client@7.10.1` (`typescript >=5.4.0`).
- **Full Database & Subscription Schema Blueprint:** See [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md).

# MediSphere Payment & Financial Security Controls (STEP 06D)

## 1. Live Provider Kill Switches & Sandbox Isolation
- `LIVE_PAYMENTS_ENABLED`, `BKASH_LIVE_ENABLED`, and `SSLCOMMERZ_LIVE_ENABLED` remain `false` (fail-closed boolean flags in `src/platform/config/env.ts`).
- `SANDBOX_PAYMENTS_ENABLED` defaults to `false` and **fails closed** in `NODE_ENV=production`, `APP_ENV=production`, or when `LIVE_PAYMENTS_ENABLED=true`.
- `MockSandboxPaymentAdapter` verifies `assertSandboxPaymentsPermitted()` on construction and every operation, rejects non-sandbox transactions, stamps `environmentMode = 'SANDBOX'` and `isSimulated = true` (enforced by PostgreSQL `CHECK` constraints), and signs synthetic events with HMAC-SHA256.
- No public "payment-success" endpoint exists, and paid subscriptions never activate from client-supplied status fields.

## 2. Authorization, Ownership & Privileged Finance Controls
- **Customer Billing Actions:** Ownership is derived strictly from verified server session identity (`USER` owner for `PATIENT`/`DOCTOR`) or active workspace RBAC (`ORG_BILLING_READ` / `ORG_BILLING_MANAGE` via `withVerifiedOrganizationTransaction` for `ENTERPRISE`). Cross-tenant billing calls return `403 AuthorizationError`.
- **Finance Administration:** Invoice credit notes, void/uncollectible status transitions, zero-charge promo settlement, ledger journal reversals, and refund approvals/rejections strictly enforce `PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE` + active MFA (`requireMfa`) + recent authentication (`requireRecentAuthentication`) + immutable security audit logging (`BILLING_LEDGER` category in `security_events`).
- **Clinical Isolation:** Commercial billing permissions and payment status never confer BMDC doctor verification, prescribing authority, or clinical record access.

## 3. PostgreSQL Row-Level Security & Secret Hygiene
- All 12 STEP 06D financial/ledger/idempotency tables enforce `ENABLE` + `FORCE ROW LEVEL SECURITY` (`NOBYPASSRLS` runtime database roles).
- Internal ledger tables (`ledger_accounts`, `ledger_journals`, `ledger_entries`) and `idempotency_keys` restrict direct SQL read/write strictly to `PLATFORM_ADMIN`/`SYSTEM` scopes so raw double-entry clearing accounts are never leaked to tenant SQL queries.
- Customer/organization queries on `billing_customers`, `invoices`, `invoice_line_items`, `invoice_adjustments`, `payment_transactions`, `payment_attempts`, `payment_event_records`, and `refunds` are isolated strictly by `owner_user_id = medisphere_current_actor_id()` (`PATIENT`/`DOCTOR`) or `tenant_id = medisphere_current_tenant_id()` (`ORGANIZATION`), with direct writes locked to `SYSTEM`/`PLATFORM_ADMIN`.
- Zero PANs, card numbers, CVVs, PINs, or live gateway merchant secrets are persisted anywhere in database schemas or logs.


## STEP 06F API Boundary Hardening Verification
- **Sandbox Invoice & Checkout Fail-Closed:** Both `POST /api/billing/invoices` and `POST /api/billing/payments/checkout` enforce `assertSandboxPaymentsPermitted(getServerEnv())`, rejecting sandbox operations whenever `SANDBOX_PAYMENTS_ENABLED=false` or `NODE_ENV=production` / `APP_ENV=production`.
- **Redirect Origin Allowlist:** Checkout `returnUrl` and `cancelUrl` are strictly validated against `APP_URL` origin to prevent open redirects.
- **Strict Input Validation:** Client-supplied `amountMinor`, `status`, and `trialDays` tampering are rejected (`400`) via strict Zod schemas.
- **Privileged MFA & Recent Auth:** Admin pricing, coupon, refund review, and sandbox settlement endpoints require `FINANCE_OPERATIONS_MANAGE` + MFA + recent authentication (`403` otherwise).

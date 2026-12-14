# MediSphere Subscription, Entitlement, Usage & Coupon Architecture

## 1. Independent Three-Category Ownership
- **`PATIENT` (`FREE`, `PLUS`, `PREMIUM_FAMILY`)** and **`DOCTOR` (`FREE`, `PRO`, `ELITE`)** belong strictly to individual `USER` accounts (`owner_user_id`), coexisting independently with zero cross-category leakage.
- **`ENTERPRISE` (`STARTER`, `BUSINESS`, `ENTERPRISE`)** belongs strictly to `ORGANIZATION` workspaces (`owner_organization_id`, `tenant_id`).

## 2. Configurable Development Quotas & Catalog Reconciliation
Development placeholder quotas live in `src/modules/subscriptions/domain/dev-quotas.ts` (overridable via bounded integer env vars or catalog updates) and are seeded deterministically into PostgreSQL `plan_entitlements`:

| Category / Plan | AI / Copilot Requests / Month | Staff Seats | Branches | Custom Quote / Notes |
|---|---:|---:|---:|---|
| `PATIENT_FREE` | 10 | — | — | Individual free fallback tier |
| `PATIENT_PLUS` | 100 | — | — | 14-day single-use trial eligible |
| `PATIENT_PREMIUM_FAMILY` | 500 | — | — | Up to 6 family profiles |
| `DOCTOR_FREE` | 0 | — | — | Credential verification never paywalled |
| `DOCTOR_PRO` | 100 | — | — | Practice analytics & multi-chamber |
| `DOCTOR_ELITE` | 500 | — | — | Priority directory placement |
| `ENTERPRISE_STARTER` | 500 | 5 | 1 | Organization workspace plan |
| `ENTERPRISE_BUSINESS` | 2,500 | 25 | 5 | Multi-branch hospital/clinic |
| `ENTERPRISE_ENTERPRISE` | Contract-configurable | Contract-configurable | Contract-configurable | Fails closed (`0` / denied) until explicit `SubscriptionEntitlementOverride` is granted by MFA Finance Admin |

> Note: Clinical AI (`CLINICAL_AI_ENABLED=false`), live medical services (`LIVE_MEDICAL_SERVICES_ENABLED=false`), and live payments (`LIVE_PAYMENTS_ENABLED=false`) remain disabled by default. AI quotas govern commercial metering capacity only and never assert AI services are live.

## 3. Effective Entitlement Resolution & Safety Separation
- Entitlement resolution (`src/modules/subscriptions/entitlement-service.ts`) reads live PostgreSQL `subscriptions` + `plan_entitlements` + non-expired `subscription_entitlement_overrides` and runs inline lazy expiration (`lazilySyncInlineExpirationInTx`) before returning a decision.
- Missing keys or `requiresContractConfig = true` rows without an active override **never** default to unlimited access.
- **Individual expiration / cancellation / grace:** falls back to `PATIENT_FREE` or `DOCTOR_FREE`.
- **Enterprise expiration / cancellation:** enters non-destructive `restrictedWorkspaceRecoveryMode` (preserves all staff, branches, records, and security workflows; restricts new branch creation, invitations, and member activations).
- **Clinical & Security Separation:** `NON_PURCHASABLE_PRIVILEGES` and `clinical:*` keys are rejected by both application logic and PostgreSQL `CHECK` constraints, while `ALWAYS_ALLOWED_SAFETY_CAPABILITIES` remain permitted regardless of billing status.

## 4. Usage Reset Rules (Monthly & Annual Subscriptions)
- All monthly consumable quotas (`usage_meters`) are keyed by **`(owner_type, owner_id, category, metric_key, window_start)`** using canonical UTC calendar months (`[YYYY-MM-01T00:00:00Z, next-month-01T00:00:00Z)`).
- Both **monthly** and **annual** subscriptions reset consumable usage counters on the UTC monthly boundary so annual customers receive fresh monthly AI allowances every month without waiting 12 months.
- Because meters are keyed by owner + category + metric + month window rather than `subscription_id` or `plan_price_id`, **switching tiers or toggling `MONTHLY` <-> `ANNUAL` mid-month never resets `consumedUnits` or `reservedUnits`**.
- Concurrency safety is enforced via atomic row creation (`ON CONFLICT DO NOTHING`), row-level `SELECT ... FOR UPDATE`, and an append-only idempotent `usage_records` ledger (`CONSUME`, `RESERVE`, `COMMIT_RESERVATION`, `RELEASE`).

## 5. Coupon Rounding, Isolation & Settlement Boundary
- Coupons (`src/modules/subscriptions/coupon-service.ts`) support integer `PERCENTAGE_BPS` (`HALF_EVEN` rounding via `src/platform/money`) and `FIXED_BDT_MINOR` BDT discounts.
- Coupons cannot be applied to `FREE` plans (`originalAmountMinor <= 0n`) and cannot reduce `CUSTOM_QUOTE` enterprise quotations to zero (`finalAmountMinor > 0n` enforced in code and DB `CHECK`).
- **Strict Separation:** Validation (`validateCouponForTarget`) is read-only; Reservation (`reserveCouponForCheckout`) holds capacity with `coupons FOR UPDATE` + per-owner advisory lock without activating any subscription; Finalization (`REDEEMED`) occurs exclusively inside the verified settlement boundary (`confirmPaidSubscriptionActivationInTx` invoked via `settleSandboxPaymentTransaction`, `settleZeroPayablePromotionalInvoice`, or MFA-verified `confirmPaidSubscriptionActivation`).

## 6. Atomic Settlement, Proration & Zero-Charge Integration (STEP 06D)
- **Composable Transaction Boundary:** `confirmPaidSubscriptionActivationInTx` and `renewSubscriptionInTx` accept the active Prisma transaction `tx` so invoice closure, payment capture, balanced double-entry ledger posting, coupon finalization, subscription activation/upgrade/renewal, and security audit logging commit or roll back as a single PostgreSQL atomic unit.
- **Failed Upgrade Protection:** Failed or canceled upgrade payments record immutable `payment_attempts` and `payment_event_records` without disturbing the user/organization's existing `ACTIVE` tier.
- **Zero-Payable Promotional Invoices:** Fixed plans reduced to `0` net payable by legitimate coupons/proration settle through the audited `settleZeroPayablePromotionalInvoice` workflow (`ZERO_CHARGE_PROMO`), never by fabricating gateway cash transactions; `CUSTOM_QUOTE` agreements can never become zero-cost.
- **Grandfathered Historical Prices:** Subscribers retain read visibility via `plan_prices_subscriber_history_select_policy` for historical price versions bound to their subscription while public catalogs display active prices only.

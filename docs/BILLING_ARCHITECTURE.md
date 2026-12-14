# MediSphere Billing & Invoice Architecture (STEP 06D)

## 1. Core Design Principles
- **Server-Only Financial Computation:** Client requests never supply prices, coupon discounts, proration credits, or payable totals. All invoice calculations run strictly server-side from versioned `plan_prices`, verified `customAgreementRef` + `customAgreedAmountMinor`, server proration, and active `RESERVED` coupon redemptions.
- **BDT Minor-Unit Arithmetic:** All monetary values use PostgreSQL `BIGINT` and TypeScript `bigint` in integer BDT paisa (`1 BDT = 100 paisa`) via `@/platform/money`.
- **Simulated Environment Separation:** Every STEP 06D invoice, payment, refund, and journal is tagged `environmentMode = 'SANDBOX'` and `isSimulated = true`. Live providers (`BKASH`, `SSLCOMMERZ`) remain disabled behind `LIVE_PAYMENTS_ENABLED=false`.

## 2. Invoice Lifecycle & Immutability
Supported `InvoiceStatus` states:
- `DRAFT`: Transient construction state while line items are attached inside the issuing transaction.
- `OPEN`: Issued, locked financial terms, awaiting payment or zero-charge settlement.
- `PAID`: Settled via `PAYMENT_SETTLEMENT` or `ZERO_CHARGE_PROMO` (`amountPaidMinor` + `paidAt` recorded; refund balances tracked separately via `amountRefundedMinor`).
- `VOID`: Canceled prior to payment by authorized MFA Finance Admin.
- `UNCOLLECTIBLE`: Written off as uncollectible after collection failure.

Once an invoice leaves `DRAFT`:
- PostgreSQL trigger `invoices_immutable_terms` blocks updates to `invoice_number`, owner fields, `subtotal_minor`, `discount_total_minor`, `proration_net_minor`, `total_payable_minor`, `currency`, `plan_price_id`, `snapshot_*`, `environment_mode`, and `is_simulated`, and blocks `DELETE`.
- `invoice_line_items_lock_issued` blocks `INSERT`/`UPDATE`/`DELETE` on line items after issuance.
- Post-issuance adjustments are recorded exclusively as append-only credit notes in `invoice_adjustments`.

## 3. Jurisdiction & Tax Documentation Notice (Future Compliance)
- STEP 06D stores `taxPlaceholderNote` metadata on `billing_customers` without applying fabricated tax rates or VAT claims.
- Prior to commercial live launch in Bangladesh or international jurisdictions, NBR/VAT invoicing rules, statutory tax registration fields, sequential fiscal numbering, and jurisdiction-specific tax calculation hooks must undergo formal legal and accounting sign-off.

## 4. Payment Checkout, Idempotency & Atomic Subscription Settlement
- `createPaymentCheckout` creates a `PENDING` `PaymentTransaction` with an immutable `expectedAmountMinor` snapshot, `checkoutExpiresAt`, `PaymentAttempt` #1, and `PaymentEventRecord`.
- `idempotency_keys` enforces `(scope, owner_key, idempotency_key)` uniqueness paired with a canonical SHA-256 `payloadHash`. Identical retries replay cleanly; reusing a key with different payload parameters fails with `409 ConflictError`.
- `settleSandboxPaymentTransaction` runs inside one `ReadCommitted` transaction with `FOR UPDATE` row locks on `payment_transactions` and `invoices`, atomically updating the payment (`SUCCEEDED`), marking the invoice `PAID`, posting a balanced double-entry `LedgerJournal`, finalizing `RESERVED` coupons (`REDEEMED`), and invoking `confirmPaidSubscriptionActivationInTx` or `renewSubscriptionInTx`. Any error rolls back every step cleanly.
- Failed or canceled attempts transition payment status to `FAILED` or `CANCELED` and leave existing `ACTIVE` subscriptions untouched.
- Zero-payable fixed promotional invoices settle via audited `settleZeroPayablePromotionalInvoice` (`ZERO_CHARGE_PROMO`), never via fake gateway cash records.

## 5. Refunds & Access/Credit Policy
- `requestRefund` validates cumulative refund bounds (`settledAmountMinor` minus in-flight/settled refunds) under a `payment_transactions FOR UPDATE` row lock so concurrent refund requests cannot over-refund.
- `approveAndSettleRefund` (MFA + recent-auth `FINANCE_OPERATIONS_MANAGE` only) settles full or partial simulated refunds, updates `refundedAmountMinor` and `invoice.amountRefundedMinor`, and posts a balanced `REFUND` reversal journal while leaving the original payment and ledger history untouched.
- **Access & Entitlement Impact:** Refunds do not silently cancel active subscriptions, delete historical usage records, or restore consumed coupons; subscription cancellation or suspension must be triggered explicitly so clinical safety floors and tenant states remain deterministic and auditable.


## STEP 06E–06F Functional API Inventory & Browser E2E Verification
- **22 Functional API Routes:** `/api/subscriptions` (`GET/POST`), `/api/subscriptions/proration-preview`, `/api/subscriptions/downgrade`, `/api/subscriptions/cancel`, `/api/subscriptions/reactivate`, `/api/subscriptions/entitlements`, `/api/subscriptions/coupons/validate`, `/api/subscriptions/enterprise-quote`, `/api/billing/profile`, `/api/billing/invoices`, `/api/billing/invoices/[invoiceId]`, `/api/billing/payments`, `/api/billing/payments/checkout`, `/api/billing/refunds`, `/api/organization/subscription`, `/api/admin/subscriptions`, `/api/admin/subscriptions/overrides`, `/api/admin/coupons`, `/api/admin/coupons/[couponId]`, `/api/admin/billing`, `/api/admin/billing/refunds/[refundId]/review`, and `/api/admin/billing/sandbox-settle`.
- **12 Bilingual EN/BN Pages:** `/pricing`, `/pricing/patients`, `/pricing/doctors`, `/pricing/enterprise`, `/account/subscriptions`, `/account/billing`, `/account/invoices`, `/organization/subscription`, `/admin/subscriptions`, `/admin/plans`, `/admin/coupons`, `/admin/billing`.
- **Playwright Browser E2E:** Configured in `playwright.config.ts` with `scripts/e2e/start-test-server.mjs` bound strictly to `medisphere_test` (`3/3` Chromium tests passed across 375px/768px/1440px, EN/BN switching, and live form flows).

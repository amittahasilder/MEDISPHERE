-- CreateEnum
CREATE TYPE "FinancialStream" AS ENUM ('PLATFORM_SUBSCRIPTION', 'CONSULTATION_FEE', 'PLATFORM_COMMISSION', 'REFUND', 'PROVIDER_SETTLEMENT');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'OPEN', 'PAID', 'VOID', 'UNCOLLECTIBLE');

-- CreateEnum
CREATE TYPE "InvoiceLineItemType" AS ENUM ('SUBSCRIPTION_CHARGE', 'PRORATION_CREDIT', 'PRORATION_CHARGE', 'COUPON_DISCOUNT', 'CREDIT_NOTE_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PaymentProviderCode" AS ENUM ('MOCK_SANDBOX', 'BKASH', 'SSLCOMMERZ', 'ZERO_CHARGE_PROMO');

-- CreateEnum
CREATE TYPE "PaymentEnvironmentMode" AS ENUM ('SANDBOX', 'LIVE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('INITIATED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'REVENUE', 'CONTRA_REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "LedgerEntryDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "LedgerJournalStatus" AS ENUM ('DRAFT', 'POSTED', 'REVERSED');

-- CreateTable
CREATE TABLE "billing_customers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "legal_name" VARCHAR(200) NOT NULL,
    "billing_email" VARCHAR(320) NOT NULL,
    "billing_phone" VARCHAR(40),
    "billing_address" VARCHAR(400),
    "country_code" CHAR(2) NOT NULL DEFAULT 'BD',
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "tax_placeholder_note" VARCHAR(240),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "billing_customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_number" VARCHAR(64) NOT NULL,
    "billing_customer_id" UUID NOT NULL,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "subscription_id" UUID,
    "plan_price_id" UUID,
    "stream" "FinancialStream" NOT NULL,
    "status" "InvoiceStatus" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "subtotal_minor" BIGINT NOT NULL,
    "discount_total_minor" BIGINT NOT NULL DEFAULT 0,
    "proration_net_minor" BIGINT NOT NULL DEFAULT 0,
    "credit_adjustment_minor" BIGINT NOT NULL DEFAULT 0,
    "total_payable_minor" BIGINT NOT NULL,
    "amount_paid_minor" BIGINT NOT NULL DEFAULT 0,
    "amount_refunded_minor" BIGINT NOT NULL DEFAULT 0,
    "period_start" TIMESTAMPTZ(6),
    "period_end" TIMESTAMPTZ(6),
    "issued_at" TIMESTAMPTZ(6),
    "due_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "snapshot_customer_name" VARCHAR(200) NOT NULL,
    "snapshot_customer_email" VARCHAR(320) NOT NULL,
    "snapshot_plan_code" VARCHAR(60),
    "snapshot_plan_display_name" VARCHAR(120),
    "snapshot_unit_amount_minor" BIGINT,
    "custom_agreement_ref" VARCHAR(120),
    "notes" VARCHAR(500),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_line_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "item_type" "InvoiceLineItemType" NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_amount_minor" BIGINT NOT NULL,
    "net_amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "plan_price_id" UUID,
    "coupon_redemption_id" UUID,
    "period_start" TIMESTAMPTZ(6),
    "period_end" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_adjustments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "adjustment_number" VARCHAR(64) NOT NULL,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "amount_minor" BIGINT NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_transactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "billing_customer_id" UUID NOT NULL,
    "subscription_id" UUID,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "provider" "PaymentProviderCode" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "status" "PaymentStatus" NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "expected_amount_minor" BIGINT NOT NULL,
    "settled_amount_minor" BIGINT NOT NULL DEFAULT 0,
    "refunded_amount_minor" BIGINT NOT NULL DEFAULT 0,
    "provider_session_id" VARCHAR(128),
    "provider_transaction_ref" VARCHAR(128),
    "checkout_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "settled_at" TIMESTAMPTZ(6),
    "failed_at" TIMESTAMPTZ(6),
    "failure_code" VARCHAR(80),
    "failure_reason" VARCHAR(400),
    "idempotency_key" VARCHAR(128),
    "payload_hash" VARCHAR(64) NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_transaction_id" UUID NOT NULL,
    "attempt_number" INTEGER NOT NULL,
    "provider" "PaymentProviderCode" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "status" "PaymentAttemptStatus" NOT NULL,
    "attempted_amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "provider_reference" VARCHAR(128),
    "error_code" VARCHAR(80),
    "error_message" VARCHAR(400),
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_event_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_transaction_id" UUID NOT NULL,
    "provider" "PaymentProviderCode" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "event_type" VARCHAR(80) NOT NULL,
    "provider_event_ref" VARCHAR(128),
    "status_before" "PaymentStatus",
    "status_after" "PaymentStatus" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "metadata" JSONB,
    "actor_user_id" UUID NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_event_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "refund_number" VARCHAR(64) NOT NULL,
    "payment_transaction_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "provider" "PaymentProviderCode" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "amount_minor" BIGINT NOT NULL,
    "is_full_refund" BOOLEAN NOT NULL,
    "status" "RefundStatus" NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "rejection_reason" VARCHAR(500),
    "provider_refund_ref" VARCHAR(128),
    "requested_by_user_id" UUID NOT NULL,
    "approved_by_user_id" UUID,
    "idempotency_key" VARCHAR(128),
    "payload_hash" VARCHAR(64) NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "approved_at" TIMESTAMPTZ(6),
    "settled_at" TIMESTAMPTZ(6),
    "rejected_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(80) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "account_type" "LedgerAccountType" NOT NULL,
    "default_stream" "FinancialStream" NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_journals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "journal_number" VARCHAR(64) NOT NULL,
    "stream" "FinancialStream" NOT NULL,
    "status" "LedgerJournalStatus" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "source_type" VARCHAR(60) NOT NULL,
    "source_id" UUID NOT NULL,
    "financial_event_key" VARCHAR(160) NOT NULL,
    "reverses_journal_id" UUID,
    "description" VARCHAR(400) NOT NULL,
    "posted_by_user_id" UUID NOT NULL,
    "posted_at" TIMESTAMPTZ(6),
    "request_id" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ledger_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "journal_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "direction" "LedgerEntryDirection" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "stream" "FinancialStream" NOT NULL,
    "environment_mode" "PaymentEnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "memo" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "scope" VARCHAR(60) NOT NULL,
    "owner_key" VARCHAR(120) NOT NULL,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "tenant_id" UUID,
    "payload_hash" VARCHAR(64) NOT NULL,
    "response_status" VARCHAR(40) NOT NULL,
    "resource_type" VARCHAR(60),
    "resource_id" UUID,
    "response_snapshot" JSONB,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_customers_owner_user_id_key" ON "billing_customers"("owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_customers_owner_organization_id_key" ON "billing_customers"("owner_organization_id");

-- CreateIndex
CREATE INDEX "billing_customers_tenant_idx" ON "billing_customers"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "invoices_user_status_created_idx" ON "invoices"("owner_user_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "invoices_org_status_created_idx" ON "invoices"("owner_organization_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "invoices_subscription_idx" ON "invoices"("subscription_id", "created_at");

-- CreateIndex
CREATE INDEX "invoices_tenant_idx" ON "invoices"("tenant_id");

-- CreateIndex
CREATE INDEX "invoices_env_sim_status_idx" ON "invoices"("environment_mode", "is_simulated", "status");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_line_items_invoice_line_unique" ON "invoice_line_items"("invoice_id", "line_number");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_adjustments_adjustment_number_key" ON "invoice_adjustments"("adjustment_number");

-- CreateIndex
CREATE INDEX "invoice_adjustments_invoice_idx" ON "invoice_adjustments"("invoice_id");

-- CreateIndex
CREATE INDEX "invoice_adjustments_tenant_idx" ON "invoice_adjustments"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_provider_session_id_key" ON "payment_transactions"("provider_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_provider_transaction_ref_key" ON "payment_transactions"("provider_transaction_ref");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_idempotency_key_key" ON "payment_transactions"("idempotency_key");

-- CreateIndex
CREATE INDEX "payment_transactions_invoice_status_idx" ON "payment_transactions"("invoice_id", "status");

-- CreateIndex
CREATE INDEX "payment_transactions_user_status_idx" ON "payment_transactions"("owner_user_id", "status");

-- CreateIndex
CREATE INDEX "payment_transactions_org_status_idx" ON "payment_transactions"("owner_organization_id", "status");

-- CreateIndex
CREATE INDEX "payment_transactions_tenant_idx" ON "payment_transactions"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_tx_attempt_unique" ON "payment_attempts"("payment_transaction_id", "attempt_number");

-- CreateIndex
CREATE UNIQUE INDEX "payment_event_records_provider_event_ref_key" ON "payment_event_records"("provider_event_ref");

-- CreateIndex
CREATE INDEX "payment_event_records_tx_occurred_idx" ON "payment_event_records"("payment_transaction_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_refund_number_key" ON "refunds"("refund_number");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_provider_refund_ref_key" ON "refunds"("provider_refund_ref");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_idempotency_key_key" ON "refunds"("idempotency_key");

-- CreateIndex
CREATE INDEX "refunds_tx_status_idx" ON "refunds"("payment_transaction_id", "status");

-- CreateIndex
CREATE INDEX "refunds_invoice_status_idx" ON "refunds"("invoice_id", "status");

-- CreateIndex
CREATE INDEX "refunds_tenant_idx" ON "refunds"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_code_key" ON "ledger_accounts"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_journals_journal_number_key" ON "ledger_journals"("journal_number");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_journals_financial_event_key_key" ON "ledger_journals"("financial_event_key");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_journals_reverses_journal_id_key" ON "ledger_journals"("reverses_journal_id");

-- CreateIndex
CREATE INDEX "ledger_journals_stream_env_idx" ON "ledger_journals"("stream", "environment_mode", "is_simulated");

-- CreateIndex
CREATE INDEX "ledger_journals_source_idx" ON "ledger_journals"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "ledger_journals_tenant_idx" ON "ledger_journals"("tenant_id");

-- CreateIndex
CREATE INDEX "ledger_entries_account_created_idx" ON "ledger_entries"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "ledger_entries_tenant_idx" ON "ledger_entries"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_journal_line_unique" ON "ledger_entries"("journal_id", "line_number");

-- CreateIndex
CREATE INDEX "idempotency_keys_expires_idx" ON "idempotency_keys"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_keys_scope_owner_key_unique" ON "idempotency_keys"("scope", "owner_key", "idempotency_key");

-- AddForeignKey
ALTER TABLE "billing_customers" ADD CONSTRAINT "billing_customers_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_customers" ADD CONSTRAINT "billing_customers_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_billing_customer_id_fkey" FOREIGN KEY ("billing_customer_id") REFERENCES "billing_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_plan_price_id_fkey" FOREIGN KEY ("plan_price_id") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_line_items" ADD CONSTRAINT "invoice_line_items_plan_price_id_fkey" FOREIGN KEY ("plan_price_id") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_adjustments" ADD CONSTRAINT "invoice_adjustments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_billing_customer_id_fkey" FOREIGN KEY ("billing_customer_id") REFERENCES "billing_customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_event_records" ADD CONSTRAINT "payment_event_records_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_transaction_id_fkey" FOREIGN KEY ("payment_transaction_id") REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_journals" ADD CONSTRAINT "ledger_journals_reverses_journal_id_fkey" FOREIGN KEY ("reverses_journal_id") REFERENCES "ledger_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_journal_id_fkey" FOREIGN KEY ("journal_id") REFERENCES "ledger_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 06D Constraints, Deferred Double-Entry Validation,
-- Financial Immutability Triggers & FORCE ROW LEVEL SECURITY
-- =============================================================================

-- 1. Billing Customers & Ownership Checks
ALTER TABLE "billing_customers"
  ADD CONSTRAINT "billing_customers_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "billing_customers_name_not_blank" CHECK (length(trim("legal_name")) > 0),
  ADD CONSTRAINT "billing_customers_email_not_blank" CHECK (length(trim("billing_email")) > 3),
  ADD CONSTRAINT "billing_customers_currency_bdt" CHECK ("currency" = 'BDT');

-- 2. Invoices, Line Items & Adjustments Integrity
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "invoices_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "invoices_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  ),
  ADD CONSTRAINT "invoices_amounts_valid" CHECK (
    "subtotal_minor" >= 0
    AND "discount_total_minor" >= 0
    AND "credit_adjustment_minor" >= 0
    AND "total_payable_minor" >= 0
    AND "amount_paid_minor" >= 0
    AND "amount_refunded_minor" >= 0
    AND "amount_refunded_minor" <= "amount_paid_minor"
  ),
  ADD CONSTRAINT "invoices_period_valid" CHECK (
    "period_start" IS NULL OR "period_end" IS NULL OR "period_end" > "period_start"
  );

ALTER TABLE "invoice_line_items"
  ADD CONSTRAINT "invoice_line_items_qty_positive" CHECK ("quantity" > 0),
  ADD CONSTRAINT "invoice_line_items_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "invoice_line_items_sign_valid" CHECK (
    ("item_type" IN ('SUBSCRIPTION_CHARGE', 'PRORATION_CHARGE') AND "net_amount_minor" >= 0)
    OR ("item_type" IN ('PRORATION_CREDIT', 'COUPON_DISCOUNT', 'CREDIT_NOTE_ADJUSTMENT') AND "net_amount_minor" <= 0)
  );

ALTER TABLE "invoice_adjustments"
  ADD CONSTRAINT "invoice_adjustments_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "invoice_adjustments_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "invoice_adjustments_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "invoice_adjustments_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  );

-- 3. Payment Transactions, Attempts, Events & Refunds Integrity
ALTER TABLE "payment_transactions"
  ADD CONSTRAINT "payment_transactions_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "payment_transactions_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "payment_transactions_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  ),
  ADD CONSTRAINT "payment_transactions_sandbox_provider_isolated" CHECK (
    "provider" <> 'MOCK_SANDBOX' OR ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
  ),
  ADD CONSTRAINT "payment_transactions_amounts_valid" CHECK (
    "expected_amount_minor" >= 0
    AND "settled_amount_minor" >= 0
    AND "settled_amount_minor" <= "expected_amount_minor"
    AND "refunded_amount_minor" >= 0
    AND "refunded_amount_minor" <= "settled_amount_minor"
    AND ("expected_amount_minor" > 0 OR "provider" = 'ZERO_CHARGE_PROMO')
  );

CREATE UNIQUE INDEX "payment_transactions_one_succeeded_per_invoice"
  ON "payment_transactions" ("invoice_id")
  WHERE "status" = 'SUCCEEDED';

ALTER TABLE "payment_attempts"
  ADD CONSTRAINT "payment_attempts_amount_non_neg" CHECK ("attempted_amount_minor" >= 0),
  ADD CONSTRAINT "payment_attempts_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "payment_attempts_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  );

ALTER TABLE "payment_event_records"
  ADD CONSTRAINT "payment_event_records_amount_non_neg" CHECK ("amount_minor" >= 0),
  ADD CONSTRAINT "payment_event_records_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "payment_event_records_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  );

ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "refunds_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "refunds_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "refunds_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  ),
  ADD CONSTRAINT "refunds_sandbox_provider_isolated" CHECK (
    "provider" <> 'MOCK_SANDBOX' OR ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
  );

-- 4. Double-Entry Ledger Constraints
ALTER TABLE "ledger_accounts"
  ADD CONSTRAINT "ledger_accounts_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "ledger_accounts_code_not_blank" CHECK (length(trim("code")) > 0);

ALTER TABLE "ledger_journals"
  ADD CONSTRAINT "ledger_journals_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "ledger_journals_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "ledger_journals_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  ),
  ADD CONSTRAINT "ledger_journals_not_self_reversal" CHECK (
    "reverses_journal_id" IS NULL OR "reverses_journal_id" <> "id"
  );

ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entries_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "ledger_entries_amount_positive" CHECK ("amount_minor" > 0),
  ADD CONSTRAINT "ledger_entries_currency_bdt" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "ledger_entries_env_sim_match" CHECK (
    ("environment_mode" = 'SANDBOX' AND "is_simulated" = true)
    OR ("environment_mode" = 'LIVE' AND "is_simulated" = false)
  );

-- 5. Triggers: Org Tenant Validation, Invoice Immutability, Append-Only Financial Tables & Deferred Balance Check
CREATE TRIGGER "billing_customers_tenant_check"
BEFORE INSERT OR UPDATE ON "billing_customers"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE TRIGGER "invoices_tenant_check"
BEFORE INSERT OR UPDATE ON "invoices"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE TRIGGER "payment_transactions_tenant_check"
BEFORE INSERT OR UPDATE ON "payment_transactions"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE TRIGGER "refunds_tenant_check"
BEFORE INSERT OR UPDATE ON "refunds"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE TRIGGER "ledger_journals_tenant_check"
BEFORE INSERT OR UPDATE ON "ledger_journals"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE OR REPLACE FUNCTION public.medisphere_enforce_immutable_issued_invoice()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoices cannot be deleted; void or credit-adjust instead'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    IF OLD.invoice_number IS DISTINCT FROM NEW.invoice_number
       OR OLD.billing_customer_id IS DISTINCT FROM NEW.billing_customer_id
       OR OLD.owner_type IS DISTINCT FROM NEW.owner_type
       OR OLD.owner_user_id IS DISTINCT FROM NEW.owner_user_id
       OR OLD.owner_organization_id IS DISTINCT FROM NEW.owner_organization_id
       OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
       OR OLD.subscription_id IS DISTINCT FROM NEW.subscription_id
       OR OLD.plan_price_id IS DISTINCT FROM NEW.plan_price_id
       OR OLD.stream IS DISTINCT FROM NEW.stream
       OR OLD.environment_mode IS DISTINCT FROM NEW.environment_mode
       OR OLD.is_simulated IS DISTINCT FROM NEW.is_simulated
       OR OLD.currency IS DISTINCT FROM NEW.currency
       OR OLD.subtotal_minor IS DISTINCT FROM NEW.subtotal_minor
       OR OLD.discount_total_minor IS DISTINCT FROM NEW.discount_total_minor
       OR OLD.proration_net_minor IS DISTINCT FROM NEW.proration_net_minor
       OR OLD.total_payable_minor IS DISTINCT FROM NEW.total_payable_minor
       OR OLD.snapshot_customer_name IS DISTINCT FROM NEW.snapshot_customer_name
       OR OLD.snapshot_customer_email IS DISTINCT FROM NEW.snapshot_customer_email
       OR OLD.snapshot_plan_code IS DISTINCT FROM NEW.snapshot_plan_code
       OR OLD.snapshot_unit_amount_minor IS DISTINCT FROM NEW.snapshot_unit_amount_minor
       OR OLD.custom_agreement_ref IS DISTINCT FROM NEW.custom_agreement_ref THEN
      RAISE EXCEPTION 'Issued invoice financial terms and snapshots are immutable'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "invoices_immutable_terms"
BEFORE UPDATE OR DELETE ON "invoices"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_enforce_immutable_issued_invoice();

CREATE OR REPLACE FUNCTION public.medisphere_lock_issued_invoice_lines()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_inv_id uuid;
  v_status "InvoiceStatus";
BEGIN
  v_inv_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
  SELECT status INTO v_status FROM public.invoices WHERE id = v_inv_id;
  IF NOT FOUND OR v_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'invoice_line_items are immutable once invoice is issued out of DRAFT'
      USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER "invoice_line_items_lock_issued"
BEFORE INSERT OR UPDATE OR DELETE ON "invoice_line_items"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_lock_issued_invoice_lines();

CREATE OR REPLACE FUNCTION public.medisphere_reject_financial_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is strictly append-only; % operations are prohibited', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "invoice_adjustments_immutable"
BEFORE UPDATE OR DELETE ON "invoice_adjustments"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_financial_event_mutation();

CREATE TRIGGER "payment_attempts_immutable"
BEFORE UPDATE OR DELETE ON "payment_attempts"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_financial_event_mutation();

CREATE TRIGGER "payment_event_records_immutable"
BEFORE UPDATE OR DELETE ON "payment_event_records"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_financial_event_mutation();

CREATE OR REPLACE FUNCTION public.medisphere_enforce_ledger_entry_rules()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_journal RECORD;
  v_acct_code varchar(80);
BEGIN
  SELECT status, currency, stream, environment_mode, is_simulated, owner_type, owner_user_id, owner_organization_id, tenant_id
  INTO v_journal
  FROM public.ledger_journals
  WHERE id = NEW.journal_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced ledger_journal (%) does not exist', NEW.journal_id
      USING ERRCODE = '23503';
  END IF;

  IF v_journal.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Cannot insert ledger entries into finalized (%) journal', v_journal.status
      USING ERRCODE = '42501';
  END IF;

  IF v_journal.currency <> NEW.currency
     OR v_journal.stream <> NEW.stream
     OR v_journal.environment_mode <> NEW.environment_mode
     OR v_journal.is_simulated <> NEW.is_simulated
     OR v_journal.owner_type <> NEW.owner_type
     OR v_journal.owner_user_id IS DISTINCT FROM NEW.owner_user_id
     OR v_journal.owner_organization_id IS DISTINCT FROM NEW.owner_organization_id
     OR v_journal.tenant_id IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'ledger_entry metadata (currency/stream/environment/owner) must match parent ledger_journal'
      USING ERRCODE = '23514';
  END IF;

  SELECT code INTO v_acct_code FROM public.ledger_accounts WHERE id = NEW.account_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced ledger_account (%) does not exist', NEW.account_id
      USING ERRCODE = '23503';
  END IF;

  -- Strict consultation escrow vs subscription revenue boundary
  IF NEW.stream = 'CONSULTATION_FEE' AND v_acct_code IN ('REVENUE_PLATFORM_SUBSCRIPTION', 'CONTRA_REVENUE_SUBSCRIPTION_REFUND') THEN
    RAISE EXCEPTION 'CONSULTATION_FEE gross funds cannot be posted to subscription revenue accounts'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ledger_entries_validate_insert"
BEFORE INSERT ON "ledger_entries"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_enforce_ledger_entry_rules();

CREATE TRIGGER "ledger_entries_immutable"
BEFORE UPDATE OR DELETE ON "ledger_entries"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_financial_event_mutation();

CREATE OR REPLACE FUNCTION public.medisphere_enforce_ledger_journal_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Finalized ledger_journals cannot be deleted'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status IN ('POSTED', 'REVERSED') THEN
    IF NOT (OLD.status = 'POSTED' AND NEW.status = 'REVERSED') THEN
      RAISE EXCEPTION 'Finalized ledger_journals are immutable; post an explicit reversal journal instead'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.journal_number IS DISTINCT FROM NEW.journal_number
       OR OLD.stream IS DISTINCT FROM NEW.stream
       OR OLD.environment_mode IS DISTINCT FROM NEW.environment_mode
       OR OLD.is_simulated IS DISTINCT FROM NEW.is_simulated
       OR OLD.owner_type IS DISTINCT FROM NEW.owner_type
       OR OLD.owner_user_id IS DISTINCT FROM NEW.owner_user_id
       OR OLD.owner_organization_id IS DISTINCT FROM NEW.owner_organization_id
       OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
       OR OLD.currency IS DISTINCT FROM NEW.currency
       OR OLD.source_type IS DISTINCT FROM NEW.source_type
       OR OLD.source_id IS DISTINCT FROM NEW.source_id
       OR OLD.financial_event_key IS DISTINCT FROM NEW.financial_event_key
       OR OLD.reverses_journal_id IS DISTINCT FROM NEW.reverses_journal_id THEN
      RAISE EXCEPTION 'Finalized ledger_journal attributes cannot be altered during reversal marking'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "ledger_journals_immutable"
BEFORE UPDATE OR DELETE ON "ledger_journals"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_enforce_ledger_journal_immutability();

-- Deferred commit-boundary double-entry validation: unbalanced POSTED/REVERSED journals CANNOT commit!
CREATE OR REPLACE FUNCTION public.medisphere_verify_ledger_journal_balanced()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_journal RECORD;
  v_entry_count integer;
  v_debit_sum bigint;
  v_credit_sum bigint;
BEGIN
  SELECT id, status INTO v_journal FROM public.ledger_journals WHERE id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_journal.status IN ('POSTED', 'REVERSED') THEN
    SELECT
      COUNT(*),
      COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_minor ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_minor ELSE 0 END), 0)
    INTO v_entry_count, v_debit_sum, v_credit_sum
    FROM public.ledger_entries
    WHERE journal_id = v_journal.id;

    IF v_entry_count < 2 THEN
      RAISE EXCEPTION 'Finalized ledger journal (%) must contain at least 2 entries', v_journal.id
        USING ERRCODE = '23514';
    END IF;

    IF v_debit_sum <= 0 OR v_debit_sum <> v_credit_sum THEN
      RAISE EXCEPTION 'Unbalanced ledger journal (%): debits (%) != credits (%)', v_journal.id, v_debit_sum, v_credit_sum
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_journals_balanced_on_commit"
AFTER INSERT OR UPDATE ON "ledger_journals"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_verify_ledger_journal_balanced();

-- 6. ENABLE + FORCE ROW LEVEL SECURITY across STEP 06D Financial Tables
ALTER TABLE "billing_customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "billing_customers" FORCE ROW LEVEL SECURITY;

CREATE POLICY "billing_customers_select_policy"
ON "billing_customers" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    ("owner_type" = 'USER' AND "owner_user_id" = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
    OR ("owner_type" = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND "tenant_id" = public.medisphere_current_tenant_id())
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "billing_customers_system_write_policy"
ON "billing_customers" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoices" FORCE ROW LEVEL SECURITY;

CREATE POLICY "invoices_select_policy"
ON "invoices" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    ("owner_type" = 'USER' AND "owner_user_id" = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
    OR ("owner_type" = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND "tenant_id" = public.medisphere_current_tenant_id())
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "invoices_system_write_policy"
ON "invoices" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "invoice_line_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_line_items" FORCE ROW LEVEL SECURITY;

CREATE POLICY "invoice_line_items_select_policy"
ON "invoice_line_items" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
    OR EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = invoice_line_items.invoice_id
        AND (
          (i.owner_type = 'USER' AND i.owner_user_id = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
          OR (i.owner_type = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND i.tenant_id = public.medisphere_current_tenant_id())
        )
    )
  )
);

CREATE POLICY "invoice_line_items_system_write_policy"
ON "invoice_line_items" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "invoice_adjustments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "invoice_adjustments" FORCE ROW LEVEL SECURITY;

CREATE POLICY "invoice_adjustments_select_policy"
ON "invoice_adjustments" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    ("owner_type" = 'USER' AND "owner_user_id" = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
    OR ("owner_type" = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND "tenant_id" = public.medisphere_current_tenant_id())
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "invoice_adjustments_system_write_policy"
ON "invoice_adjustments" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "payment_transactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_transactions" FORCE ROW LEVEL SECURITY;

CREATE POLICY "payment_transactions_select_policy"
ON "payment_transactions" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    ("owner_type" = 'USER' AND "owner_user_id" = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
    OR ("owner_type" = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND "tenant_id" = public.medisphere_current_tenant_id())
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "payment_transactions_system_write_policy"
ON "payment_transactions" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "payment_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_attempts" FORCE ROW LEVEL SECURITY;

CREATE POLICY "payment_attempts_select_policy"
ON "payment_attempts" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
    OR EXISTS (
      SELECT 1 FROM public.payment_transactions pt
      WHERE pt.id = payment_attempts.payment_transaction_id
        AND (
          (pt.owner_type = 'USER' AND pt.owner_user_id = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
          OR (pt.owner_type = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND pt.tenant_id = public.medisphere_current_tenant_id())
        )
    )
  )
);

CREATE POLICY "payment_attempts_system_write_policy"
ON "payment_attempts" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "payment_event_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_event_records" FORCE ROW LEVEL SECURITY;

CREATE POLICY "payment_event_records_select_policy"
ON "payment_event_records" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
    OR EXISTS (
      SELECT 1 FROM public.payment_transactions pt
      WHERE pt.id = payment_event_records.payment_transaction_id
        AND (
          (pt.owner_type = 'USER' AND pt.owner_user_id = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
          OR (pt.owner_type = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND pt.tenant_id = public.medisphere_current_tenant_id())
        )
    )
  )
);

CREATE POLICY "payment_event_records_system_write_policy"
ON "payment_event_records" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "refunds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "refunds" FORCE ROW LEVEL SECURITY;

CREATE POLICY "refunds_select_policy"
ON "refunds" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    ("owner_type" = 'USER' AND "owner_user_id" = public.medisphere_current_actor_id() AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR'))
    OR ("owner_type" = 'ORGANIZATION' AND public.medisphere_current_tenant_id() IS NOT NULL AND "tenant_id" = public.medisphere_current_tenant_id())
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "refunds_system_write_policy"
ON "refunds" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

-- Internal Double-Entry Ledger Tables: strictly restricted to PLATFORM_ADMIN / SYSTEM (never leaked to regular customer SQL scopes)
ALTER TABLE "ledger_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ledger_accounts" FORCE ROW LEVEL SECURITY;

CREATE POLICY "ledger_accounts_admin_all_policy"
ON "ledger_accounts" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "ledger_journals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ledger_journals" FORCE ROW LEVEL SECURITY;

CREATE POLICY "ledger_journals_admin_all_policy"
ON "ledger_journals" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "ledger_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ledger_entries" FORCE ROW LEVEL SECURITY;

CREATE POLICY "ledger_entries_admin_all_policy"
ON "ledger_entries" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "idempotency_keys" FORCE ROW LEVEL SECURITY;

CREATE POLICY "idempotency_keys_admin_all_policy"
ON "idempotency_keys" FOR ALL
USING (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'))
WITH CHECK (public.medisphere_current_actor_id() IS NOT NULL AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM'));

-- CreateEnum
CREATE TYPE "SubscriptionCategory" AS ENUM ('PATIENT', 'DOCTOR', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "PlanTierCode" AS ENUM ('FREE', 'PLUS', 'PREMIUM_FAMILY', 'PRO', 'ELITE', 'STARTER', 'BUSINESS', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "SubscriptionOwnerType" AS ENUM ('USER', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'ANNUAL');

-- CreateEnum
CREATE TYPE "PricingMode" AS ENUM ('FREE', 'FIXED', 'CUSTOM_QUOTE');

-- CreateEnum
CREATE TYPE "EntitlementValueType" AS ENUM ('BOOLEAN', 'INTEGER', 'UNLIMITED');

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(60) NOT NULL,
    "category" "SubscriptionCategory" NOT NULL,
    "tier_code" "PlanTierCode" NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "allowed_owner_type" "SubscriptionOwnerType" NOT NULL,
    "trial_eligible" BOOLEAN NOT NULL DEFAULT false,
    "default_trial_days" INTEGER NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_prices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "plan_id" UUID NOT NULL,
    "billing_interval" "BillingInterval" NOT NULL,
    "pricing_mode" "PricingMode" NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'BDT',
    "unit_amount_minor" BIGINT,
    "version" INTEGER NOT NULL,
    "is_dev_placeholder" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_to" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_entitlements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "plan_id" UUID NOT NULL,
    "feature_key" VARCHAR(80) NOT NULL,
    "value_type" "EntitlementValueType" NOT NULL,
    "bool_value" BOOLEAN,
    "int_limit" BIGINT,
    "is_public_visible" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "plan_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

-- CreateIndex
CREATE INDEX "subscription_plans_cat_active_sort_idx" ON "subscription_plans"("category", "is_active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_category_tier_unique" ON "subscription_plans"("category", "tier_code");

-- CreateIndex
CREATE INDEX "plan_prices_plan_active_idx" ON "plan_prices"("plan_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "plan_prices_plan_interval_currency_ver_unique" ON "plan_prices"("plan_id", "billing_interval", "currency", "version");

-- CreateIndex
CREATE INDEX "plan_entitlements_feature_idx" ON "plan_entitlements"("feature_key");

-- CreateIndex
CREATE UNIQUE INDEX "plan_entitlements_plan_feature_unique" ON "plan_entitlements"("plan_id", "feature_key");

-- AddForeignKey
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_entitlements" ADD CONSTRAINT "plan_entitlements_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- MediSphere STEP 06A Database Integrity, Price Versioning Immutability & RLS
-- =============================================================================

-- 1. Plan Category, Tier & Ownership Pairing Checks
ALTER TABLE "subscription_plans"
  ADD CONSTRAINT "subscription_plans_code_not_blank" CHECK (length(trim("code")) > 0),
  ADD CONSTRAINT "subscription_plans_display_name_not_blank" CHECK (length(trim("display_name")) > 0),
  ADD CONSTRAINT "subscription_plans_trial_days_non_neg" CHECK ("default_trial_days" >= 0),
  ADD CONSTRAINT "subscription_plans_category_tier_valid" CHECK (
    ("category" = 'PATIENT' AND "tier_code" IN ('FREE', 'PLUS', 'PREMIUM_FAMILY') AND "allowed_owner_type" = 'USER')
    OR ("category" = 'DOCTOR' AND "tier_code" IN ('FREE', 'PRO', 'ELITE') AND "allowed_owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "tier_code" IN ('STARTER', 'BUSINESS', 'ENTERPRISE') AND "allowed_owner_type" = 'ORGANIZATION')
  );

-- 2. Versioned Price Integrity Checks (CUSTOM_QUOTE is NEVER zero-cost 0)
ALTER TABLE "plan_prices"
  ADD CONSTRAINT "plan_prices_version_positive" CHECK ("version" >= 1),
  ADD CONSTRAINT "plan_prices_currency_bdt_iso" CHECK ("currency" = 'BDT'),
  ADD CONSTRAINT "plan_prices_mode_amount_valid" CHECK (
    ("pricing_mode" = 'FREE' AND "unit_amount_minor" = 0)
    OR ("pricing_mode" = 'FIXED' AND "unit_amount_minor" > 0)
    OR ("pricing_mode" = 'CUSTOM_QUOTE' AND "unit_amount_minor" IS NULL)
  ),
  ADD CONSTRAINT "plan_prices_effective_window_valid" CHECK (
    "effective_to" IS NULL OR "effective_to" >= "effective_from"
  );

-- At most one active price per (plan, interval, currency)
CREATE UNIQUE INDEX "plan_prices_one_active_per_plan_interval_currency_unique"
  ON "plan_prices" ("plan_id", "billing_interval", "currency")
  WHERE "is_active" = true;

-- 3. Entitlement Value Integrity & Clinical Privilege Exclusion Check
ALTER TABLE "plan_entitlements"
  ADD CONSTRAINT "plan_entitlements_feature_not_blank" CHECK (length(trim("feature_key")) > 0),
  ADD CONSTRAINT "plan_entitlements_feature_not_clinical" CHECK (
    "feature_key" NOT IN (
      'DOCTOR_BMDC_VERIFICATION',
      'CLINICAL_PRESCRIBING_AUTHORITY',
      'CLINICAL_DIAGNOSIS_PRIVILEGE',
      'UNAUTHORIZED_PATIENT_RECORD_ACCESS',
      'PLATFORM_ADMIN_PRIVILEGE'
    )
    AND "feature_key" NOT LIKE 'clinical:%'
  ),
  ADD CONSTRAINT "plan_entitlements_value_type_valid" CHECK (
    ("value_type" = 'BOOLEAN' AND "bool_value" IS NOT NULL AND "int_limit" IS NULL)
    OR ("value_type" = 'INTEGER' AND "int_limit" IS NOT NULL AND "int_limit" >= 0 AND "bool_value" IS NULL)
    OR ("value_type" = 'UNLIMITED' AND "bool_value" IS NULL AND "int_limit" IS NULL)
  );

-- 4. Immutable Versioned Price Trigger
--    Historical plan_prices financial terms cannot be updated or deleted.
--    Only deactivating (`is_active = true -> false`, `effective_to`) when publishing a new version is permitted.
CREATE OR REPLACE FUNCTION public.medisphere_enforce_immutable_plan_price()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'plan_prices history is immutable; DELETE operations are prohibited'
      USING ERRCODE = '42501';
  END IF;

  IF OLD."plan_id" IS DISTINCT FROM NEW."plan_id"
     OR OLD."billing_interval" IS DISTINCT FROM NEW."billing_interval"
     OR OLD."pricing_mode" IS DISTINCT FROM NEW."pricing_mode"
     OR OLD."currency" IS DISTINCT FROM NEW."currency"
     OR OLD."unit_amount_minor" IS DISTINCT FROM NEW."unit_amount_minor"
     OR OLD."version" IS DISTINCT FROM NEW."version"
     OR OLD."is_dev_placeholder" IS DISTINCT FROM NEW."is_dev_placeholder"
     OR OLD."effective_from" IS DISTINCT FROM NEW."effective_from"
     OR (OLD."is_active" = false AND NEW."is_active" = true) THEN
    RAISE EXCEPTION 'plan_prices terms are immutable; publish a new price version instead of mutating history'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "plan_prices_immutable_terms"
BEFORE UPDATE OR DELETE ON "plan_prices"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_enforce_immutable_plan_price();

-- 5. PostgreSQL ENABLE + FORCE ROW LEVEL SECURITY on Subscription Catalog Tables
--    Safe public read projection on active entries; writes strictly restricted to PLATFORM_ADMIN / SYSTEM.
ALTER TABLE "subscription_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_plans" FORCE ROW LEVEL SECURITY;

CREATE POLICY "subscription_plans_select_policy"
ON "subscription_plans"
FOR SELECT
USING (
  "is_active" = true
  OR (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'subscription_plans'
  )
);

CREATE POLICY "subscription_plans_write_policy"
ON "subscription_plans"
FOR ALL
USING (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'subscription_plans'
  )
)
WITH CHECK (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'subscription_plans'
  )
);

ALTER TABLE "plan_prices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plan_prices" FORCE ROW LEVEL SECURITY;

CREATE POLICY "plan_prices_select_policy"
ON "plan_prices"
FOR SELECT
USING (
  "is_active" = true
  OR (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'plan_prices'
  )
);

CREATE POLICY "plan_prices_write_policy"
ON "plan_prices"
FOR ALL
USING (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'plan_prices'
  )
)
WITH CHECK (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'plan_prices'
  )
);

ALTER TABLE "plan_entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plan_entitlements" FORCE ROW LEVEL SECURITY;

CREATE POLICY "plan_entitlements_select_policy"
ON "plan_entitlements"
FOR SELECT
USING (
  "is_public_visible" = true
  OR (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'plan_entitlements'
  )
);

CREATE POLICY "plan_entitlements_write_policy"
ON "plan_entitlements"
FOR ALL
USING (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'plan_entitlements'
  )
)
WITH CHECK (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'plan_entitlements'
  )
);

-- CreateEnum
CREATE TYPE "UsageRecordAction" AS ENUM ('CONSUME', 'RESERVE', 'RELEASE', 'COMMIT_RESERVATION');

-- CreateEnum
CREATE TYPE "CouponDiscountType" AS ENUM ('PERCENTAGE_BPS', 'FIXED_BDT_MINOR');

-- CreateEnum
CREATE TYPE "CouponRedemptionStatus" AS ENUM ('RESERVED', 'REDEEMED', 'RELEASED', 'EXPIRED');

-- AlterTable
ALTER TABLE "plan_entitlements" ADD COLUMN     "requires_contract_config" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "subscription_entitlement_overrides" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "category" "SubscriptionCategory" NOT NULL,
    "feature_key" VARCHAR(80) NOT NULL,
    "value_type" "EntitlementValueType" NOT NULL,
    "bool_value" BOOLEAN,
    "int_limit" BIGINT,
    "reason" VARCHAR(500) NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "granted_by_user_id" UUID NOT NULL,
    "revoked_by_user_id" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_entitlement_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_meters" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "category" "SubscriptionCategory" NOT NULL,
    "metric_key" VARCHAR(80) NOT NULL,
    "window_start" TIMESTAMPTZ(6) NOT NULL,
    "window_end" TIMESTAMPTZ(6) NOT NULL,
    "consumed_units" BIGINT NOT NULL DEFAULT 0,
    "reserved_units" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "usage_meters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "meter_id" UUID NOT NULL,
    "subscription_id" UUID,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "category" "SubscriptionCategory" NOT NULL,
    "metric_key" VARCHAR(80) NOT NULL,
    "action" "UsageRecordAction" NOT NULL,
    "units" BIGINT NOT NULL,
    "reservation_id" UUID,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "metadata" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(64) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "discount_type" "CouponDiscountType" NOT NULL,
    "discount_bps" INTEGER,
    "discount_minor" BIGINT,
    "valid_from" TIMESTAMPTZ(6) NOT NULL,
    "valid_until" TIMESTAMPTZ(6),
    "restricted_category" "SubscriptionCategory",
    "eligible_plan_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "eligible_intervals" "BillingInterval"[] DEFAULT ARRAY[]::"BillingInterval"[],
    "min_purchase_minor" BIGINT,
    "max_discount_minor" BIGINT,
    "max_global_redemptions" INTEGER,
    "max_per_owner_redemptions" INTEGER,
    "first_purchase_only" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "current_reserved_count" INTEGER NOT NULL DEFAULT 0,
    "current_redeemed_count" INTEGER NOT NULL DEFAULT 0,
    "created_by_user_id" UUID NOT NULL,
    "deactivated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupon_redemptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "coupon_id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "category" "SubscriptionCategory" NOT NULL,
    "plan_code" VARCHAR(60) NOT NULL,
    "billing_interval" "BillingInterval" NOT NULL,
    "pricing_mode" "PricingMode" NOT NULL,
    "original_amount_minor" BIGINT NOT NULL,
    "discount_amount_minor" BIGINT NOT NULL,
    "final_amount_minor" BIGINT NOT NULL,
    "status" "CouponRedemptionStatus" NOT NULL,
    "reservation_expires_at" TIMESTAMPTZ(6),
    "redeemed_at" TIMESTAMPTZ(6),
    "released_at" TIMESTAMPTZ(6),
    "release_reason" VARCHAR(300),
    "idempotency_key" VARCHAR(128),
    "actor_user_id" UUID NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sub_entitlement_overrides_user_idx" ON "subscription_entitlement_overrides"("owner_user_id", "category", "feature_key", "is_active");

-- CreateIndex
CREATE INDEX "sub_entitlement_overrides_org_idx" ON "subscription_entitlement_overrides"("owner_organization_id", "category", "feature_key", "is_active");

-- CreateIndex
CREATE INDEX "sub_entitlement_overrides_tenant_idx" ON "subscription_entitlement_overrides"("tenant_id");

-- CreateIndex
CREATE INDEX "usage_meters_user_lookup_idx" ON "usage_meters"("owner_user_id", "category", "metric_key", "window_start");

-- CreateIndex
CREATE INDEX "usage_meters_org_lookup_idx" ON "usage_meters"("owner_organization_id", "category", "metric_key", "window_start");

-- CreateIndex
CREATE INDEX "usage_meters_tenant_idx" ON "usage_meters"("tenant_id");

-- CreateIndex
CREATE INDEX "usage_records_meter_occurred_idx" ON "usage_records"("meter_id", "occurred_at");

-- CreateIndex
CREATE INDEX "usage_records_reservation_action_idx" ON "usage_records"("reservation_id", "action");

-- CreateIndex
CREATE INDEX "usage_records_tenant_idx" ON "usage_records"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

-- CreateIndex
CREATE INDEX "coupons_active_validity_idx" ON "coupons"("is_active", "valid_from", "valid_until");

-- CreateIndex
CREATE INDEX "coupon_redemptions_coupon_status_idx" ON "coupon_redemptions"("coupon_id", "status");

-- CreateIndex
CREATE INDEX "coupon_redemptions_user_coupon_idx" ON "coupon_redemptions"("owner_user_id", "coupon_id", "status");

-- CreateIndex
CREATE INDEX "coupon_redemptions_org_coupon_idx" ON "coupon_redemptions"("owner_organization_id", "coupon_id", "status");

-- CreateIndex
CREATE INDEX "coupon_redemptions_sub_status_idx" ON "coupon_redemptions"("subscription_id", "status");

-- CreateIndex
CREATE INDEX "coupon_redemptions_tenant_idx" ON "coupon_redemptions"("tenant_id");

-- AddForeignKey
ALTER TABLE "subscription_entitlement_overrides" ADD CONSTRAINT "subscription_entitlement_overrides_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_entitlement_overrides" ADD CONSTRAINT "subscription_entitlement_overrides_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_meters" ADD CONSTRAINT "usage_meters_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_meters" ADD CONSTRAINT "usage_meters_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_meter_id_fkey" FOREIGN KEY ("meter_id") REFERENCES "usage_meters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 06C Entitlement Overrides, Usage Metering, Coupons & FORCE RLS
-- =============================================================================

-- 1. Subscription Entitlement Overrides Constraints & Uniqueness
ALTER TABLE "subscription_entitlement_overrides"
  ADD CONSTRAINT "sub_entitlement_overrides_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "sub_entitlement_overrides_category_owner_valid" CHECK (
    ("category" IN ('PATIENT', 'DOCTOR') AND "owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "owner_type" = 'ORGANIZATION')
  ),
  ADD CONSTRAINT "sub_entitlement_overrides_feature_not_blank" CHECK (length(trim("feature_key")) > 0),
  ADD CONSTRAINT "sub_entitlement_overrides_feature_not_clinical" CHECK (
    "feature_key" NOT IN (
      'DOCTOR_BMDC_VERIFICATION',
      'CLINICAL_PRESCRIBING_AUTHORITY',
      'CLINICAL_DIAGNOSIS_PRIVILEGE',
      'UNAUTHORIZED_PATIENT_RECORD_ACCESS',
      'PLATFORM_ADMIN_PRIVILEGE'
    )
    AND "feature_key" NOT LIKE 'clinical:%'
  ),
  ADD CONSTRAINT "sub_entitlement_overrides_value_valid" CHECK (
    ("value_type" = 'BOOLEAN' AND "bool_value" IS NOT NULL AND "int_limit" IS NULL)
    OR ("value_type" = 'INTEGER' AND "int_limit" IS NOT NULL AND "int_limit" >= 0 AND "bool_value" IS NULL)
    OR ("value_type" = 'UNLIMITED' AND "bool_value" IS NULL AND "int_limit" IS NULL)
  ),
  ADD CONSTRAINT "sub_entitlement_overrides_window_valid" CHECK (
    "expires_at" IS NULL OR "expires_at" > "starts_at"
  ),
  ADD CONSTRAINT "sub_entitlement_overrides_reason_not_blank" CHECK (length(trim("reason")) >= 3);

CREATE UNIQUE INDEX "sub_entitlement_overrides_active_user_unique"
  ON "subscription_entitlement_overrides" ("owner_user_id", "category", "feature_key")
  WHERE "owner_type" = 'USER' AND "is_active" = true;

CREATE UNIQUE INDEX "sub_entitlement_overrides_active_org_unique"
  ON "subscription_entitlement_overrides" ("owner_organization_id", "category", "feature_key")
  WHERE "owner_type" = 'ORGANIZATION' AND "is_active" = true;

-- 2. Usage Meters & Append-Only Idempotent Usage Records Constraints
ALTER TABLE "usage_meters"
  ADD CONSTRAINT "usage_meters_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "usage_meters_category_owner_valid" CHECK (
    ("category" IN ('PATIENT', 'DOCTOR') AND "owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "owner_type" = 'ORGANIZATION')
  ),
  ADD CONSTRAINT "usage_meters_metric_not_blank" CHECK (length(trim("metric_key")) > 0),
  ADD CONSTRAINT "usage_meters_window_valid" CHECK ("window_end" > "window_start"),
  ADD CONSTRAINT "usage_meters_non_negative" CHECK ("consumed_units" >= 0 AND "reserved_units" >= 0);

CREATE UNIQUE INDEX "usage_meters_user_window_unique"
  ON "usage_meters" ("owner_user_id", "category", "metric_key", "window_start")
  WHERE "owner_type" = 'USER';

CREATE UNIQUE INDEX "usage_meters_org_window_unique"
  ON "usage_meters" ("owner_organization_id", "category", "metric_key", "window_start")
  WHERE "owner_type" = 'ORGANIZATION';

ALTER TABLE "usage_records"
  ADD CONSTRAINT "usage_records_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "usage_records_category_owner_valid" CHECK (
    ("category" IN ('PATIENT', 'DOCTOR') AND "owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "owner_type" = 'ORGANIZATION')
  ),
  ADD CONSTRAINT "usage_records_units_positive" CHECK ("units" > 0),
  ADD CONSTRAINT "usage_records_idempotency_not_blank" CHECK (length(trim("idempotency_key")) >= 4);

CREATE UNIQUE INDEX "usage_records_user_idem_unique"
  ON "usage_records" ("owner_user_id", "category", "metric_key", "action", "idempotency_key")
  WHERE "owner_type" = 'USER';

CREATE UNIQUE INDEX "usage_records_org_idem_unique"
  ON "usage_records" ("owner_organization_id", "category", "metric_key", "action", "idempotency_key")
  WHERE "owner_type" = 'ORGANIZATION';

-- 3. Coupons & Coupon Redemptions Integrity Constraints
ALTER TABLE "coupons"
  ADD CONSTRAINT "coupons_code_normalized" CHECK (
    "code" = upper(trim("code")) AND length(trim("code")) >= 3 AND length(trim("code")) <= 64
  ),
  ADD CONSTRAINT "coupons_display_name_not_blank" CHECK (length(trim("display_name")) > 0),
  ADD CONSTRAINT "coupons_discount_valid" CHECK (
    ("discount_type" = 'PERCENTAGE_BPS' AND "discount_bps" IS NOT NULL AND "discount_bps" >= 1 AND "discount_bps" <= 10000 AND "discount_minor" IS NULL)
    OR ("discount_type" = 'FIXED_BDT_MINOR' AND "discount_minor" IS NOT NULL AND "discount_minor" > 0 AND "discount_bps" IS NULL)
  ),
  ADD CONSTRAINT "coupons_validity_window" CHECK ("valid_until" IS NULL OR "valid_until" > "valid_from"),
  ADD CONSTRAINT "coupons_min_purchase_non_neg" CHECK ("min_purchase_minor" IS NULL OR "min_purchase_minor" >= 0),
  ADD CONSTRAINT "coupons_max_discount_positive" CHECK ("max_discount_minor" IS NULL OR "max_discount_minor" > 0),
  ADD CONSTRAINT "coupons_max_global_positive" CHECK ("max_global_redemptions" IS NULL OR "max_global_redemptions" > 0),
  ADD CONSTRAINT "coupons_max_per_owner_positive" CHECK ("max_per_owner_redemptions" IS NULL OR "max_per_owner_redemptions" > 0),
  ADD CONSTRAINT "coupons_counts_non_negative" CHECK ("current_reserved_count" >= 0 AND "current_redeemed_count" >= 0),
  ADD CONSTRAINT "coupons_global_capacity_valid" CHECK (
    "max_global_redemptions" IS NULL OR ("current_reserved_count" + "current_redeemed_count" <= "max_global_redemptions")
  );

ALTER TABLE "coupon_redemptions"
  ADD CONSTRAINT "coupon_redemptions_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "coupon_redemptions_category_owner_valid" CHECK (
    ("category" IN ('PATIENT', 'DOCTOR') AND "owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "owner_type" = 'ORGANIZATION')
  ),
  ADD CONSTRAINT "coupon_redemptions_amounts_valid" CHECK (
    "original_amount_minor" > 0
    AND "discount_amount_minor" >= 0
    AND "discount_amount_minor" <= "original_amount_minor"
    AND "final_amount_minor" = ("original_amount_minor" - "discount_amount_minor")
  ),
  ADD CONSTRAINT "coupon_redemptions_not_free" CHECK ("pricing_mode" <> 'FREE'),
  ADD CONSTRAINT "coupon_redemptions_custom_quote_never_zero" CHECK (
    "pricing_mode" <> 'CUSTOM_QUOTE' OR "final_amount_minor" > 0
  );

CREATE UNIQUE INDEX "coupon_redemptions_sub_coupon_active_unique"
  ON "coupon_redemptions" ("subscription_id", "coupon_id")
  WHERE "status" IN ('RESERVED', 'REDEEMED');

CREATE UNIQUE INDEX "coupon_redemptions_user_idem_unique"
  ON "coupon_redemptions" ("owner_user_id", "coupon_id", "idempotency_key")
  WHERE "owner_type" = 'USER' AND "idempotency_key" IS NOT NULL;

CREATE UNIQUE INDEX "coupon_redemptions_org_idem_unique"
  ON "coupon_redemptions" ("owner_organization_id", "coupon_id", "idempotency_key")
  WHERE "owner_type" = 'ORGANIZATION' AND "idempotency_key" IS NOT NULL;

-- 4. PostgreSQL Validation & Immutability Triggers
CREATE OR REPLACE FUNCTION public.medisphere_validate_org_tenant_ownership()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_org_tenant uuid;
BEGIN
  IF NEW.owner_type = 'ORGANIZATION' THEN
    SELECT tenant_workspace_id INTO v_org_tenant
    FROM public.organizations
    WHERE id = NEW.owner_organization_id;

    IF NOT FOUND OR v_org_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Organization tenant_id (%) does not match organization workspace (%)', NEW.tenant_id, v_org_tenant
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "sub_entitlement_overrides_tenant_check"
BEFORE INSERT OR UPDATE ON "subscription_entitlement_overrides"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE TRIGGER "usage_meters_tenant_check"
BEFORE INSERT OR UPDATE ON "usage_meters"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_org_tenant_ownership();

CREATE OR REPLACE FUNCTION public.medisphere_validate_usage_record_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_meter RECORD;
  v_sub RECORD;
BEGIN
  SELECT owner_type, owner_user_id, owner_organization_id, tenant_id, category, metric_key
  INTO v_meter
  FROM public.usage_meters
  WHERE id = NEW.meter_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced usage_meter (%) does not exist', NEW.meter_id
      USING ERRCODE = '23503';
  END IF;

  IF v_meter.owner_type IS DISTINCT FROM NEW.owner_type
     OR v_meter.owner_user_id IS DISTINCT FROM NEW.owner_user_id
     OR v_meter.owner_organization_id IS DISTINCT FROM NEW.owner_organization_id
     OR v_meter.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR v_meter.category IS DISTINCT FROM NEW.category
     OR v_meter.metric_key IS DISTINCT FROM NEW.metric_key THEN
    RAISE EXCEPTION 'usage_record owner/category/metric does not match usage_meter'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.subscription_id IS NOT NULL THEN
    SELECT owner_type, owner_user_id, owner_organization_id, category
    INTO v_sub
    FROM public.subscriptions
    WHERE id = NEW.subscription_id;

    IF NOT FOUND OR v_sub.owner_type IS DISTINCT FROM NEW.owner_type OR v_sub.category IS DISTINCT FROM NEW.category THEN
      RAISE EXCEPTION 'usage_record subscription reference ownership/category mismatch'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "usage_records_integrity_check"
BEFORE INSERT ON "usage_records"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_usage_record_integrity();

CREATE OR REPLACE FUNCTION public.medisphere_reject_usage_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'usage_records is strictly append-only; % operations are prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "usage_records_immutable"
BEFORE UPDATE OR DELETE ON "usage_records"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_usage_record_mutation();

CREATE OR REPLACE FUNCTION public.medisphere_validate_coupon_redemption_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_sub RECORD;
  v_org_tenant uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'coupon_redemptions cannot be deleted; release reservations cleanly'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'REDEEMED' THEN
    RAISE EXCEPTION 'Finalized REDEEMED coupon redemption records are strictly immutable'
      USING ERRCODE = '42501';
  END IF;

  SELECT owner_type, owner_user_id, owner_organization_id, tenant_id, category
  INTO v_sub
  FROM public.subscriptions
  WHERE id = NEW.subscription_id;

  IF NOT FOUND
     OR v_sub.owner_type IS DISTINCT FROM NEW.owner_type
     OR v_sub.owner_user_id IS DISTINCT FROM NEW.owner_user_id
     OR v_sub.owner_organization_id IS DISTINCT FROM NEW.owner_organization_id
     OR v_sub.category IS DISTINCT FROM NEW.category THEN
    RAISE EXCEPTION 'coupon_redemptions owner/category does not match subscription'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.owner_type = 'ORGANIZATION' THEN
    SELECT tenant_workspace_id INTO v_org_tenant
    FROM public.organizations
    WHERE id = NEW.owner_organization_id;

    IF NOT FOUND OR v_org_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'coupon_redemptions tenant_id mismatch'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "coupon_redemptions_integrity_and_immutable"
BEFORE INSERT OR UPDATE OR DELETE ON "coupon_redemptions"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_coupon_redemption_integrity();

-- 5. ENABLE + FORCE ROW LEVEL SECURITY across STEP 06C Tables
ALTER TABLE "subscription_entitlement_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_entitlement_overrides" FORCE ROW LEVEL SECURITY;

CREATE POLICY "sub_entitlement_overrides_select_policy"
ON "subscription_entitlement_overrides"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR', 'SELF_MEMBERSHIP_LOOKUP')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "sub_entitlement_overrides_admin_write_policy"
ON "subscription_entitlement_overrides"
FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
);

ALTER TABLE "usage_meters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usage_meters" FORCE ROW LEVEL SECURITY;

CREATE POLICY "usage_meters_select_policy"
ON "usage_meters"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "usage_meters_insert_policy"
ON "usage_meters"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "usage_meters_update_policy"
ON "usage_meters"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

ALTER TABLE "usage_records" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usage_records" FORCE ROW LEVEL SECURITY;

CREATE POLICY "usage_records_select_policy"
ON "usage_records"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "usage_records_insert_policy"
ON "usage_records"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

ALTER TABLE "coupons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coupons" FORCE ROW LEVEL SECURITY;

CREATE POLICY "coupons_select_policy"
ON "coupons"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    "is_active" = true
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "coupons_admin_write_policy"
ON "coupons"
FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
);

ALTER TABLE "coupon_redemptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coupon_redemptions" FORCE ROW LEVEL SECURITY;

CREATE POLICY "coupon_redemptions_select_policy"
ON "coupon_redemptions"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "coupon_redemptions_insert_policy"
ON "coupon_redemptions"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND "status" = 'RESERVED'
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "coupon_redemptions_update_policy"
ON "coupon_redemptions"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    ("status" IN ('RELEASED', 'EXPIRED'))
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

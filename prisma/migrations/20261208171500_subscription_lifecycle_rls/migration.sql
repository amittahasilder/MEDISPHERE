-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELED');

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "category" "SubscriptionCategory" NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_price_id" UUID NOT NULL,
    "pending_upgrade_plan_price_id" UUID,
    "pending_downgrade_plan_price_id" UUID,
    "status" "SubscriptionStatus" NOT NULL,
    "billing_interval" "BillingInterval" NOT NULL,
    "billing_anchor_day" INTEGER NOT NULL,
    "current_period_start" TIMESTAMPTZ(6) NOT NULL,
    "current_period_end" TIMESTAMPTZ(6) NOT NULL,
    "trial_starts_at" TIMESTAMPTZ(6),
    "trial_ends_at" TIMESTAMPTZ(6),
    "grace_period_ends_at" TIMESTAMPTZ(6),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "canceled_at" TIMESTAMPTZ(6),
    "cancellation_reason" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(6),
    "custom_agreement_ref" VARCHAR(120),
    "custom_agreed_amount_minor" BIGINT,
    "idempotency_key" VARCHAR(128),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_lifecycle_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subscription_id" UUID NOT NULL,
    "tenant_id" UUID,
    "event_type" VARCHAR(80) NOT NULL,
    "previous_status" "SubscriptionStatus",
    "new_status" "SubscriptionStatus" NOT NULL,
    "from_plan_price_id" UUID,
    "to_plan_price_id" UUID,
    "proration_credit_minor" BIGINT,
    "proration_charge_minor" BIGINT,
    "net_amount_minor" BIGINT,
    "actor_user_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(128),
    "request_id" VARCHAR(128) NOT NULL,
    "metadata" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_lifecycle_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_trial_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" "SubscriptionOwnerType" NOT NULL,
    "owner_user_id" UUID,
    "owner_organization_id" UUID,
    "tenant_id" UUID,
    "category" "SubscriptionCategory" NOT NULL,
    "subscription_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_trial_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_idempotency_key_key" ON "subscriptions"("idempotency_key");

-- CreateIndex
CREATE INDEX "subscriptions_user_cat_status_idx" ON "subscriptions"("owner_user_id", "category", "status");

-- CreateIndex
CREATE INDEX "subscriptions_org_cat_status_idx" ON "subscriptions"("owner_organization_id", "category", "status");

-- CreateIndex
CREATE INDEX "subscriptions_tenant_idx" ON "subscriptions"("tenant_id");

-- CreateIndex
CREATE INDEX "subscriptions_status_period_end_idx" ON "subscriptions"("status", "current_period_end");

-- CreateIndex
CREATE INDEX "subscription_lifecycle_events_sub_occurred_idx" ON "subscription_lifecycle_events"("subscription_id", "occurred_at");

-- CreateIndex
CREATE INDEX "subscription_lifecycle_events_tenant_idx" ON "subscription_lifecycle_events"("tenant_id");

-- CreateIndex
CREATE INDEX "subscription_trial_history_tenant_idx" ON "subscription_trial_history"("tenant_id");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_owner_organization_id_fkey" FOREIGN KEY ("owner_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_price_id_fkey" FOREIGN KEY ("plan_price_id") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pending_upgrade_plan_price_id_fkey" FOREIGN KEY ("pending_upgrade_plan_price_id") REFERENCES "plan_prices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_pending_downgrade_plan_price_id_fkey" FOREIGN KEY ("pending_downgrade_plan_price_id") REFERENCES "plan_prices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_lifecycle_events" ADD CONSTRAINT "subscription_lifecycle_events_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =============================================================================
-- MediSphere STEP 06B Subscription Integrity, Trial Anti-Abuse, Immutability & RLS
-- =============================================================================

-- 1. Ownership, Category Pairing & Billing Integrity Check Constraints
ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "subscriptions_category_owner_valid" CHECK (
    ("category" IN ('PATIENT', 'DOCTOR') AND "owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "owner_type" = 'ORGANIZATION')
  ),
  ADD CONSTRAINT "subscriptions_anchor_day_valid" CHECK (
    "billing_anchor_day" >= 1 AND "billing_anchor_day" <= 31
  ),
  ADD CONSTRAINT "subscriptions_period_valid" CHECK (
    "current_period_end" > "current_period_start"
  ),
  ADD CONSTRAINT "subscriptions_custom_amount_positive" CHECK (
    "custom_agreed_amount_minor" IS NULL OR "custom_agreed_amount_minor" > 0
  );

ALTER TABLE "subscription_trial_history"
  ADD CONSTRAINT "subscription_trial_history_ownership_valid" CHECK (
    ("owner_type" = 'USER' AND "owner_user_id" IS NOT NULL AND "owner_organization_id" IS NULL AND "tenant_id" IS NULL)
    OR ("owner_type" = 'ORGANIZATION' AND "owner_organization_id" IS NOT NULL AND "tenant_id" IS NOT NULL AND "owner_user_id" IS NULL)
  ),
  ADD CONSTRAINT "subscription_trial_history_category_owner_valid" CHECK (
    ("category" IN ('PATIENT', 'DOCTOR') AND "owner_type" = 'USER')
    OR ("category" = 'ENTERPRISE' AND "owner_type" = 'ORGANIZATION')
  );

-- 2. Partial Unique Indexes Preventing Duplicate Effective Subscriptions per (Owner, Category)
--    Independent PATIENT, DOCTOR, and ENTERPRISE plans coexist cleanly.
CREATE UNIQUE INDEX "subscriptions_active_user_category_unique"
  ON "subscriptions" ("owner_user_id", "category")
  WHERE "owner_type" = 'USER' AND "status" IN ('INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE');

CREATE UNIQUE INDEX "subscriptions_active_org_category_unique"
  ON "subscriptions" ("owner_organization_id", "category")
  WHERE "owner_type" = 'ORGANIZATION' AND "status" IN ('INCOMPLETE', 'TRIALING', 'ACTIVE', 'PAST_DUE');

-- Trial Abuse Prevention: Strictly at most ONE trial ever granted per (Owner, Category)
CREATE UNIQUE INDEX "subscription_trial_history_user_cat_unique"
  ON "subscription_trial_history" ("owner_user_id", "category")
  WHERE "owner_type" = 'USER';

CREATE UNIQUE INDEX "subscription_trial_history_org_cat_unique"
  ON "subscription_trial_history" ("owner_organization_id", "category")
  WHERE "owner_type" = 'ORGANIZATION';

-- Lifecycle Idempotency Key Uniqueness per Subscription
CREATE UNIQUE INDEX "subscription_lifecycle_events_idempotency_unique"
  ON "subscription_lifecycle_events" ("subscription_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

-- 3. Relational Plan-Category & Price-Plan Integrity Trigger
CREATE OR REPLACE FUNCTION public.medisphere_validate_subscription_plan_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_plan RECORD;
  v_price RECORD;
  v_pending_price RECORD;
  v_org_tenant uuid;
BEGIN
  SELECT category, allowed_owner_type INTO v_plan
  FROM public.subscription_plans
  WHERE id = NEW.plan_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced subscription_plan (%) does not exist', NEW.plan_id
      USING ERRCODE = '23503';
  END IF;

  IF v_plan.category <> NEW.category OR v_plan.allowed_owner_type <> NEW.owner_type THEN
    RAISE EXCEPTION 'Subscription category/owner_type mismatch with plan (% / %)', v_plan.category, v_plan.allowed_owner_type
      USING ERRCODE = '23514';
  END IF;

  SELECT plan_id, pricing_mode INTO v_price
  FROM public.plan_prices
  WHERE id = NEW.plan_price_id;

  IF NOT FOUND OR v_price.plan_id <> NEW.plan_id THEN
    RAISE EXCEPTION 'plan_price_id (%) does not belong to plan_id (%)', NEW.plan_price_id, NEW.plan_id
      USING ERRCODE = '23514';
  END IF;

  IF v_price.pricing_mode = 'CUSTOM_QUOTE' AND (NEW.custom_agreement_ref IS NULL OR length(trim(NEW.custom_agreement_ref)) = 0 OR NEW.custom_agreed_amount_minor IS NULL OR NEW.custom_agreed_amount_minor <= 0) THEN
    RAISE EXCEPTION 'CUSTOM_QUOTE subscriptions require an authorized custom agreement reference and positive agreed amount'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.pending_upgrade_plan_price_id IS NOT NULL THEN
    SELECT sp.category INTO v_pending_price
    FROM public.plan_prices pp
    JOIN public.subscription_plans sp ON sp.id = pp.plan_id
    WHERE pp.id = NEW.pending_upgrade_plan_price_id;
    IF NOT FOUND OR v_pending_price.category <> NEW.category THEN
      RAISE EXCEPTION 'pending_upgrade_plan_price_id cannot cross subscription categories'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.pending_downgrade_plan_price_id IS NOT NULL THEN
    SELECT sp.category INTO v_pending_price
    FROM public.plan_prices pp
    JOIN public.subscription_plans sp ON sp.id = pp.plan_id
    WHERE pp.id = NEW.pending_downgrade_plan_price_id;
    IF NOT FOUND OR v_pending_price.category <> NEW.category THEN
      RAISE EXCEPTION 'pending_downgrade_plan_price_id cannot cross subscription categories'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.owner_type = 'ORGANIZATION' THEN
    SELECT tenant_workspace_id INTO v_org_tenant
    FROM public.organizations
    WHERE id = NEW.owner_organization_id;

    IF NOT FOUND OR v_org_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Organization subscription tenant_id (%) does not match organization workspace (%)', NEW.tenant_id, v_org_tenant
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "subscriptions_plan_integrity_check"
BEFORE INSERT OR UPDATE ON "subscriptions"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_validate_subscription_plan_integrity();

-- 4. Append-Only Immutability Trigger on subscription_lifecycle_events
CREATE OR REPLACE FUNCTION public.medisphere_reject_subscription_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'subscription_lifecycle_events is strictly append-only; % operations are prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "subscription_lifecycle_events_immutable"
BEFORE UPDATE OR DELETE ON "subscription_lifecycle_events"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_subscription_event_mutation();

-- 5. ENABLE + FORCE ROW LEVEL SECURITY across Subscription Lifecycle Tables
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;

CREATE POLICY "subscriptions_select_policy"
ON "subscriptions"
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

CREATE POLICY "subscriptions_insert_policy"
ON "subscriptions"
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

CREATE POLICY "subscriptions_update_policy"
ON "subscriptions"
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

CREATE POLICY "subscriptions_owner_delete_policy"
ON "subscriptions"
FOR DELETE
USING (
  current_user IN (
    SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'subscriptions'
  )
);

ALTER TABLE "subscription_lifecycle_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_lifecycle_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "subscription_lifecycle_events_select_policy"
ON "subscription_lifecycle_events"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "tenant_id" IS NULL
      AND EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.id = subscription_lifecycle_events.subscription_id
          AND s.owner_type = 'USER'
          AND s.owner_user_id = public.medisphere_current_actor_id()
      )
    )
    OR (
      "tenant_id" IS NOT NULL
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "subscription_lifecycle_events_insert_policy"
ON "subscription_lifecycle_events"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "tenant_id" IS NULL
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR', 'PLATFORM_ADMIN', 'SYSTEM')
    )
    OR (
      "tenant_id" IS NOT NULL
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

ALTER TABLE "subscription_trial_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_trial_history" FORCE ROW LEVEL SECURITY;

CREATE POLICY "subscription_trial_history_select_policy"
ON "subscription_trial_history"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      "owner_type" = 'USER'
      AND "owner_user_id" = public.medisphere_current_actor_id()
    )
    OR (
      "owner_type" = 'ORGANIZATION'
      AND public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "subscription_trial_history_insert_policy"
ON "subscription_trial_history"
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

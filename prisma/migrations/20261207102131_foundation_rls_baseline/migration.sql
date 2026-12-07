-- CreateEnum
CREATE TYPE "TenantWorkspaceStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AuditEventCategory" AS ENUM ('AUTHENTICATION', 'AUTHORIZATION', 'CLINICAL_ACCESS', 'DOCTOR_VERIFICATION', 'SUBSCRIPTION', 'BILLING_LEDGER', 'ADMINISTRATION', 'SAFETY_GATE');

-- CreateTable
CREATE TABLE "platform_metadata" (
    "key" VARCHAR(120) NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "platform_metadata_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "tenant_workspaces" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" VARCHAR(120) NOT NULL,
    "display_name" VARCHAR(200) NOT NULL,
    "status" "TenantWorkspaceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tenant_scoped_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_id" UUID NOT NULL,
    "setting_key" VARCHAR(120) NOT NULL,
    "setting_value" JSONB NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "updated_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tenant_scoped_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category" "AuditEventCategory" NOT NULL,
    "action" VARCHAR(120) NOT NULL,
    "actor_user_id" UUID,
    "actor_scope" VARCHAR(40) NOT NULL,
    "tenant_id" UUID,
    "target_type" VARCHAR(80) NOT NULL,
    "target_id" VARCHAR(120) NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "metadata" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenant_workspaces_slug_key" ON "tenant_workspaces"("slug");

-- CreateIndex
CREATE INDEX "tenant_workspaces_status_idx" ON "tenant_workspaces"("status");

-- CreateIndex
CREATE INDEX "tenant_scoped_settings_tenant_id_idx" ON "tenant_scoped_settings"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "tenant_scoped_settings_tenant_key_unique" ON "tenant_scoped_settings"("tenant_id", "setting_key");

-- CreateIndex
CREATE INDEX "audit_events_tenant_occurred_idx" ON "audit_events"("tenant_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_events_actor_occurred_idx" ON "audit_events"("actor_user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_events_category_occurred_idx" ON "audit_events"("category", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_events_request_id_idx" ON "audit_events"("request_id");

-- AddForeignKey
ALTER TABLE "tenant_scoped_settings" ADD CONSTRAINT "tenant_scoped_settings_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenant_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 03 Security Foundation: Check Constraints, RLS & Audit Trigger
-- =============================================================================
-- SCOPE NOTICE:
-- These RLS policies establish organization-level tenant isolation and
-- fail-closed missing-context denial. They are NOT complete production clinical
-- authorization; future patient clinical access must additionally enforce
-- application-level identity, care relationships, guardian authority, and
-- patient consent policies.

-- Non-blank relational check constraints
ALTER TABLE "tenant_workspaces"
  ADD CONSTRAINT "tenant_workspaces_slug_not_blank" CHECK (length(trim("slug")) > 0);

ALTER TABLE "tenant_scoped_settings"
  ADD CONSTRAINT "tenant_scoped_settings_key_not_blank" CHECK (length(trim("setting_key")) > 0);

ALTER TABLE "audit_events"
  ADD CONSTRAINT "audit_events_action_not_blank" CHECK (length(trim("action")) > 0),
  ADD CONSTRAINT "audit_events_request_id_not_blank" CHECK (length(trim("request_id")) > 0);

-- Safe, fail-closed transaction-local GUC helpers (never raise on missing/invalid UUID)
CREATE OR REPLACE FUNCTION public.medisphere_current_tenant_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  raw_val text;
BEGIN
  raw_val := NULLIF(current_setting('app.organization_id', true), '');
  IF raw_val IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN raw_val::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.medisphere_current_actor_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  raw_val text;
BEGIN
  raw_val := NULLIF(current_setting('app.actor_user_id', true), '');
  IF raw_val IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN raw_val::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

-- Append-only audit_events immutability guard
CREATE OR REPLACE FUNCTION public.medisphere_reject_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is strictly append-only; % operations are prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "audit_events_immutable"
BEFORE UPDATE OR DELETE ON "audit_events"
FOR EACH ROW
EXECUTE FUNCTION public.medisphere_reject_audit_mutation();

-- Grant EXECUTE on read-only RLS GUC helpers to restricted runtime roles (if present)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medisphere_dev_app') THEN
    GRANT EXECUTE ON FUNCTION public.medisphere_current_tenant_id() TO medisphere_dev_app;
    GRANT EXECUTE ON FUNCTION public.medisphere_current_actor_id() TO medisphere_dev_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medisphere_test_app') THEN
    GRANT EXECUTE ON FUNCTION public.medisphere_current_tenant_id() TO medisphere_test_app;
    GRANT EXECUTE ON FUNCTION public.medisphere_current_actor_id() TO medisphere_test_app;
  END IF;

  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM PUBLIC;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medisphere_dev_app') THEN
      REVOKE ALL ON TABLE public._prisma_migrations FROM medisphere_dev_app;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medisphere_test_app') THEN
      REVOKE ALL ON TABLE public._prisma_migrations FROM medisphere_test_app;
    END IF;
  END IF;
END
$$;

-- Enable & Force Row-Level Security on tenant_workspaces
ALTER TABLE "tenant_workspaces" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_workspaces" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_workspaces_select_policy"
ON "tenant_workspaces"
FOR SELECT
USING (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND public.medisphere_current_tenant_id() IS NOT NULL
    AND "id" = public.medisphere_current_tenant_id()
  )
  OR current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

CREATE POLICY "tenant_workspaces_owner_insert_policy"
ON "tenant_workspaces"
FOR INSERT
WITH CHECK (
  current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

CREATE POLICY "tenant_workspaces_owner_update_policy"
ON "tenant_workspaces"
FOR UPDATE
USING (
  current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
)
WITH CHECK (
  current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

CREATE POLICY "tenant_workspaces_owner_delete_policy"
ON "tenant_workspaces"
FOR DELETE
USING (
  current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

-- Enable & Force Row-Level Security on tenant_scoped_settings (strict read + write isolation)
ALTER TABLE "tenant_scoped_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenant_scoped_settings" FORCE ROW LEVEL SECURITY;

CREATE POLICY "tenant_scoped_settings_select_policy"
ON "tenant_scoped_settings"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

CREATE POLICY "tenant_scoped_settings_insert_policy"
ON "tenant_scoped_settings"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
  AND "created_by_user_id" = public.medisphere_current_actor_id()
);

CREATE POLICY "tenant_scoped_settings_update_policy"
ON "tenant_scoped_settings"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
  AND "updated_by_user_id" = public.medisphere_current_actor_id()
);

CREATE POLICY "tenant_scoped_settings_delete_policy"
ON "tenant_scoped_settings"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

-- Enable & Force Row-Level Security on audit_events (append-only, tenant-scoped reads)
ALTER TABLE "audit_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "audit_events_select_policy"
ON "audit_events"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

CREATE POLICY "audit_events_insert_policy"
ON "audit_events"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    "tenant_id" IS NULL
    OR "tenant_id" = public.medisphere_current_tenant_id()
  )
);

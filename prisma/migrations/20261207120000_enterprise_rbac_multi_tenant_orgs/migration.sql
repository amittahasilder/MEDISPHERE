-- CreateEnum
CREATE TYPE "OrganizationType" AS ENUM ('HOSPITAL', 'CLINIC', 'DIAGNOSTIC_CENTER', 'MEDICAL_PRACTICE', 'HEALTHCARE_ORGANIZATION', 'CORPORATE_HEALTH', 'PHARMACY');

-- CreateEnum
CREATE TYPE "OrganizationLifecycleStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "OrganizationRoleCode" AS ENUM ('ORG_OWNER', 'ORG_ADMIN', 'CLINIC_MANAGER', 'DOCTOR_MEMBER', 'NURSE_STAFF', 'RECEPTIONIST', 'BILLING_STAFF', 'LAB_TECHNICIAN', 'PHARMACIST', 'INVENTORY_MANAGER', 'HR_MANAGER');

-- CreateEnum
CREATE TYPE "OrganizationMembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');

-- CreateEnum
CREATE TYPE "OrganizationInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED', 'EXPIRED');

-- AlterEnum
ALTER TYPE "DoctorVerificationStatus" ADD VALUE 'REJECTED';

-- AlterEnum
ALTER TYPE "OrganizationOnboardingStatus" ADD VALUE 'INFO_REQUESTED';

-- AlterEnum
ALTER TYPE "PlatformAdminRole" ADD VALUE 'SUPER_ADMIN';
ALTER TYPE "PlatformAdminRole" ADD VALUE 'CONTENT_MODERATOR';

-- AlterEnum
ALTER TYPE "RequestedOrganizationType" ADD VALUE 'MEDICAL_PRACTICE';
ALTER TYPE "RequestedOrganizationType" ADD VALUE 'HEALTHCARE_ORGANIZATION';
ALTER TYPE "RequestedOrganizationType" ADD VALUE 'PHARMACY';

-- AlterTable
ALTER TABLE "doctor_applications" ADD COLUMN     "additional_info_notes" VARCHAR(1000),
ADD COLUMN     "credential_metadata" JSONB,
ADD COLUMN     "practice_address" VARCHAR(320),
ADD COLUMN     "qualifications" JSONB,
ADD COLUMN     "registration_authority" VARCHAR(80) NOT NULL DEFAULT 'BMDC',
ADD COLUMN     "rejection_reason" VARCHAR(500),
ADD COLUMN     "reviewed_by_user_id" UUID,
ADD COLUMN     "reviewer_notes" VARCHAR(1000),
ADD COLUMN     "revoked_at" TIMESTAMPTZ(6),
ADD COLUMN     "suspended_at" TIMESTAMPTZ(6),
ADD COLUMN     "verified_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "organization_onboarding_requests" ADD COLUMN     "additional_info_notes" VARCHAR(1000),
ADD COLUMN     "approved_organization_id" UUID,
ADD COLUMN     "business_address" VARCHAR(320),
ADD COLUMN     "contact_email" VARCHAR(320),
ADD COLUMN     "contact_phone" VARCHAR(32),
ADD COLUMN     "legal_business_name" VARCHAR(240),
ADD COLUMN     "licensing_authority" VARCHAR(120),
ADD COLUMN     "registration_number" VARCHAR(100),
ADD COLUMN     "rejection_reason" VARCHAR(500),
ADD COLUMN     "representative_name" VARCHAR(160),
ADD COLUMN     "representative_title" VARCHAR(120),
ADD COLUMN     "reviewed_at" TIMESTAMPTZ(6),
ADD COLUMN     "reviewed_by_user_id" UUID,
ADD COLUMN     "reviewer_notes" VARCHAR(1000);

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "active_branch_id" UUID,
ADD COLUMN     "active_organization_id" UUID;

-- CreateTable
CREATE TABLE "platform_role_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "role" "PlatformAdminRole" NOT NULL,
    "granted_by_user_id" UUID,
    "reason" VARCHAR(500),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_role_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_verification_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "doctor_application_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "previous_status" "DoctorVerificationStatus",
    "new_status" "DoctorVerificationStatus" NOT NULL,
    "reviewer_user_id" UUID NOT NULL,
    "evidence_summary" VARCHAR(500),
    "reason" VARCHAR(500),
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "doctor_verification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tenant_workspace_id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "legal_business_name" VARCHAR(240),
    "type" "OrganizationType" NOT NULL,
    "status" "OrganizationLifecycleStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "registration_number" VARCHAR(100),
    "licensing_authority" VARCHAR(120),
    "contact_email" VARCHAR(320),
    "contact_phone" VARCHAR(32),
    "address" VARCHAR(320),
    "approved_by_user_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "suspended_at" TIMESTAMPTZ(6),
    "suspended_reason" VARCHAR(500),
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_branches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "address" VARCHAR(320),
    "phone" VARCHAR(32),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "OrganizationRoleCode" NOT NULL,
    "status" "OrganizationMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "assigned_branch_id" UUID,
    "invited_by_user_id" UUID,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "suspended_at" TIMESTAMPTZ(6),
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_member_roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_member_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "role" "OrganizationRoleCode" NOT NULL,
    "assigned_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_member_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "role" "OrganizationRoleCode" NOT NULL,
    "assigned_branch_id" UUID,
    "token_hash" VARCHAR(128) NOT NULL,
    "status" "OrganizationInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invited_by_user_id" UUID NOT NULL,
    "accepted_by_user_id" UUID,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "rejected_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "setting_key" VARCHAR(120) NOT NULL,
    "setting_value" JSONB NOT NULL,
    "updated_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_verification_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "onboarding_request_id" UUID,
    "organization_id" UUID,
    "tenant_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "previous_status" VARCHAR(40),
    "new_status" VARCHAR(40) NOT NULL,
    "reviewer_user_id" UUID NOT NULL,
    "notes" VARCHAR(1000),
    "reason" VARCHAR(500),
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_verification_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "platform_role_assignments_user_active_idx" ON "platform_role_assignments"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_role_assignments_user_role_unique" ON "platform_role_assignments"("user_id", "role");

-- CreateIndex
CREATE INDEX "doctor_verification_events_app_occurred_idx" ON "doctor_verification_events"("doctor_application_id", "occurred_at");

-- CreateIndex
CREATE INDEX "doctor_verification_events_reviewer_idx" ON "doctor_verification_events"("reviewer_user_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_tenant_workspace_id_key" ON "organizations"("tenant_workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE INDEX "organizations_status_idx" ON "organizations"("status");

-- CreateIndex
CREATE INDEX "organizations_type_idx" ON "organizations"("type");

-- CreateIndex
CREATE INDEX "organization_branches_tenant_idx" ON "organization_branches"("tenant_id");

-- CreateIndex
CREATE INDEX "organization_branches_org_active_idx" ON "organization_branches"("organization_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "organization_branches_org_code_unique" ON "organization_branches"("organization_id", "code");

-- CreateIndex
CREATE INDEX "organization_members_tenant_status_idx" ON "organization_members"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "organization_members_user_status_idx" ON "organization_members"("user_id", "status");

-- CreateIndex
CREATE INDEX "organization_members_branch_idx" ON "organization_members"("assigned_branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_members_org_user_unique" ON "organization_members"("organization_id", "user_id");

-- CreateIndex
CREATE INDEX "organization_member_roles_tenant_idx" ON "organization_member_roles"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_member_roles_member_role_unique" ON "organization_member_roles"("organization_member_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "organization_invitations_token_hash_key" ON "organization_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "organization_invitations_tenant_status_idx" ON "organization_invitations"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "organization_invitations_org_email_idx" ON "organization_invitations"("organization_id", "email");

-- CreateIndex
CREATE INDEX "organization_invitations_expires_idx" ON "organization_invitations"("expires_at");

-- CreateIndex
CREATE INDEX "organization_settings_tenant_idx" ON "organization_settings"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_settings_org_key_unique" ON "organization_settings"("organization_id", "setting_key");

-- CreateIndex
CREATE INDEX "org_verification_events_req_occurred_idx" ON "organization_verification_events"("onboarding_request_id", "occurred_at");

-- CreateIndex
CREATE INDEX "org_verification_events_org_occurred_idx" ON "organization_verification_events"("organization_id", "occurred_at");

-- CreateIndex
CREATE INDEX "doctor_applications_bmdc_idx" ON "doctor_applications"("bmdc_registration_number");

-- CreateIndex
CREATE UNIQUE INDEX "organization_onboarding_requests_approved_organization_id_key" ON "organization_onboarding_requests"("approved_organization_id");

-- CreateIndex
CREATE INDEX "sessions_active_org_idx" ON "sessions"("active_organization_id");

-- AddForeignKey
ALTER TABLE "platform_role_assignments" ADD CONSTRAINT "platform_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_role_assignments" ADD CONSTRAINT "platform_role_assignments_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_verification_events" ADD CONSTRAINT "doctor_verification_events_doctor_application_id_fkey" FOREIGN KEY ("doctor_application_id") REFERENCES "doctor_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_verification_events" ADD CONSTRAINT "doctor_verification_events_reviewer_user_id_fkey" FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_onboarding_requests" ADD CONSTRAINT "organization_onboarding_requests_approved_organization_id_fkey" FOREIGN KEY ("approved_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_tenant_workspace_id_fkey" FOREIGN KEY ("tenant_workspace_id") REFERENCES "tenant_workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_branches" ADD CONSTRAINT "organization_branches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_assigned_branch_id_fkey" FOREIGN KEY ("assigned_branch_id") REFERENCES "organization_branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_member_roles" ADD CONSTRAINT "organization_member_roles_organization_member_id_fkey" FOREIGN KEY ("organization_member_id") REFERENCES "organization_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_assigned_branch_id_fkey" FOREIGN KEY ("assigned_branch_id") REFERENCES "organization_branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_accepted_by_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_verification_events" ADD CONSTRAINT "organization_verification_events_onboarding_request_id_fkey" FOREIGN KEY ("onboarding_request_id") REFERENCES "organization_onboarding_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_verification_events" ADD CONSTRAINT "organization_verification_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_verification_events" ADD CONSTRAINT "organization_verification_events_reviewer_user_id_fkey" FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 05 Security Hardening: Constraints, Immutability Triggers &
-- PostgreSQL ENABLE + FORCE ROW LEVEL SECURITY (Zero BYPASSRLS)
-- =============================================================================
-- TRUST BOUNDARY NOTICE:
-- Transaction-local PostgreSQL GUCs (`app.actor_user_id`, `app.organization_id`,
-- `app.actor_scope`, `app.actor_email`, `app.request_id`) are NOT independently
-- authenticated identity claims. They MUST ONLY be populated via trusted
-- server-side authorization wrappers (`withTenantTransaction`,
-- `withSelfMembershipLookupTransaction`, `withSelfInvitationLookupTransaction`,
-- `withPlatformSystemTransaction`) after live PostgreSQL session verification.
-- These policies provide organization-level multi-tenant isolation, NOT complete
-- clinical patient record access control (deferred to STEP 07 & STEP 10).

-- 1. Domain Integrity Check Constraints
ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_slug_not_blank" CHECK (length(trim("slug")) > 0),
  ADD CONSTRAINT "organizations_name_not_blank" CHECK (length(trim("name")) > 0);

ALTER TABLE "organization_branches"
  ADD CONSTRAINT "organization_branches_code_not_blank" CHECK (length(trim("code")) > 0),
  ADD CONSTRAINT "organization_branches_name_not_blank" CHECK (length(trim("name")) > 0);

ALTER TABLE "organization_settings"
  ADD CONSTRAINT "organization_settings_key_not_blank" CHECK (length(trim("setting_key")) > 0);

ALTER TABLE "organization_invitations"
  ADD CONSTRAINT "organization_invitations_email_not_blank" CHECK (length(trim("email")) > 0),
  ADD CONSTRAINT "organization_invitations_token_hash_not_blank" CHECK (length(trim("token_hash")) > 0);

-- Prevent duplicate active PENDING invitations for the same (organization, email)
CREATE UNIQUE INDEX "organization_invitations_org_email_pending_unique"
  ON "organization_invitations" ("organization_id", lower("email"))
  WHERE "status" = 'PENDING';

-- 2. Append-Only Immutability Triggers for Verification History Tables
CREATE OR REPLACE FUNCTION public.medisphere_reject_verification_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is strictly append-only; % operations are prohibited', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "organization_verification_events_immutable"
BEFORE UPDATE OR DELETE ON "organization_verification_events"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_verification_event_mutation();

CREATE TRIGGER "doctor_verification_events_immutable"
BEFORE UPDATE OR DELETE ON "doctor_verification_events"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_verification_event_mutation();

-- 3. Safe Read-Only Transaction-Local Actor Email GUC Helper
CREATE OR REPLACE FUNCTION public.medisphere_current_actor_email()
RETURNS text
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  raw_val text;
BEGIN
  raw_val := NULLIF(trim(current_setting('app.actor_email', true)), '');
  RETURN raw_val;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medisphere_dev_app') THEN
    GRANT EXECUTE ON FUNCTION public.medisphere_current_actor_email() TO medisphere_dev_app;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medisphere_test_app') THEN
    GRANT EXECUTE ON FUNCTION public.medisphere_current_actor_email() TO medisphere_test_app;
  END IF;
END
$$;

-- 4. Update tenant_workspaces policies for authorized compliance onboarding
--    while keeping ORGANIZATION_MEMBER/PATIENT/DOCTOR runtime writes strictly denied
DROP POLICY IF EXISTS "tenant_workspaces_select_policy" ON "tenant_workspaces";
DROP POLICY IF EXISTS "tenant_workspaces_owner_insert_policy" ON "tenant_workspaces";
DROP POLICY IF EXISTS "tenant_workspaces_owner_update_policy" ON "tenant_workspaces";

CREATE POLICY "tenant_workspaces_select_policy"
ON "tenant_workspaces"
FOR SELECT
USING (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND public.medisphere_current_tenant_id() IS NOT NULL
    AND "id" = public.medisphere_current_tenant_id()
  )
  OR (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

CREATE POLICY "tenant_workspaces_insert_policy"
ON "tenant_workspaces"
FOR INSERT
WITH CHECK (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

CREATE POLICY "tenant_workspaces_update_policy"
ON "tenant_workspaces"
FOR UPDATE
USING (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
)
WITH CHECK (
  (
    public.medisphere_current_actor_id() IS NOT NULL
    AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
  OR current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'tenant_workspaces'
  )
);

-- 5. Refine audit_events RLS so PLATFORM_ADMIN/SYSTEM compliance transactions can
--    atomically record & review tenant-linked audit events while tenant members
--    remain strictly isolated to their own tenant_id
DROP POLICY IF EXISTS "audit_events_select_policy" ON "audit_events";
DROP POLICY IF EXISTS "audit_events_insert_policy" ON "audit_events";

CREATE POLICY "audit_events_select_policy"
ON "audit_events"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "audit_events_insert_policy"
ON "audit_events"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

-- 6. ENABLE + FORCE ROW LEVEL SECURITY on organization_invitations
--    (Defined prior to dependent EXISTS checks; zero cyclic references)
ALTER TABLE "organization_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_invitations" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_invitations_select_policy"
ON "organization_invitations"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND lower("email") = lower(public.medisphere_current_actor_email())
    )
  )
);

CREATE POLICY "organization_invitations_insert_policy"
ON "organization_invitations"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
  AND "invited_by_user_id" = public.medisphere_current_actor_id()
);

CREATE POLICY "organization_invitations_update_policy"
ON "organization_invitations"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND lower("email") = lower(public.medisphere_current_actor_email())
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND lower("email") = lower(public.medisphere_current_actor_email())
    )
  )
);

CREATE POLICY "organization_invitations_delete_policy"
ON "organization_invitations"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

-- 7. ENABLE + FORCE ROW LEVEL SECURITY on organization_members
ALTER TABLE "organization_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_members" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_members_select_policy"
ON "organization_members"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) IN ('SELF_MEMBERSHIP_LOOKUP', 'SELF_INVITATION_LOOKUP')
      AND "user_id" = public.medisphere_current_actor_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_members_insert_policy"
ON "organization_members"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND "user_id" = public.medisphere_current_actor_id()
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.organization_invitations i
        WHERE i.organization_id = organization_members.organization_id
          AND i.tenant_id = organization_members.tenant_id
          AND lower(i.email) = lower(public.medisphere_current_actor_email())
          AND i.status = 'ACCEPTED'
          AND i.accepted_by_user_id = public.medisphere_current_actor_id()
      )
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_members_update_policy"
ON "organization_members"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND "user_id" = public.medisphere_current_actor_id()
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.organization_invitations i
        WHERE i.organization_id = organization_members.organization_id
          AND i.tenant_id = organization_members.tenant_id
          AND lower(i.email) = lower(public.medisphere_current_actor_email())
          AND i.status = 'ACCEPTED'
          AND i.accepted_by_user_id = public.medisphere_current_actor_id()
      )
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND "user_id" = public.medisphere_current_actor_id()
    )
  )
);

CREATE POLICY "organization_members_delete_policy"
ON "organization_members"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

-- 8. ENABLE + FORCE ROW LEVEL SECURITY on organization_member_roles
ALTER TABLE "organization_member_roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_member_roles" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_member_roles_select_policy"
ON "organization_member_roles"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) IN ('SELF_MEMBERSHIP_LOOKUP', 'SELF_INVITATION_LOOKUP')
      AND EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.id = organization_member_roles.organization_member_id
          AND m.user_id = public.medisphere_current_actor_id()
      )
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_member_roles_insert_policy"
ON "organization_member_roles"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.id = organization_member_roles.organization_member_id
          AND m.user_id = public.medisphere_current_actor_id()
      )
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_member_roles_update_policy"
ON "organization_member_roles"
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
);

CREATE POLICY "organization_member_roles_delete_policy"
ON "organization_member_roles"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.id = organization_member_roles.organization_member_id
          AND m.user_id = public.medisphere_current_actor_id()
      )
    )
  )
);

-- 9. ENABLE + FORCE ROW LEVEL SECURITY on organizations
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organizations_select_policy"
ON "organizations"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_workspace_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_MEMBERSHIP_LOOKUP'
      AND EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = organizations.id
          AND m.user_id = public.medisphere_current_actor_id()
      )
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.organization_invitations i
        WHERE i.organization_id = organizations.id
          AND lower(i.email) = lower(public.medisphere_current_actor_email())
      )
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organizations_insert_policy"
ON "organizations"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
);

CREATE POLICY "organizations_update_policy"
ON "organizations"
FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_workspace_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_workspace_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organizations_owner_delete_policy"
ON "organizations"
FOR DELETE
USING (
  current_user IN (
    SELECT tableowner
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'organizations'
  )
);

-- 10. ENABLE + FORCE ROW LEVEL SECURITY on organization_branches
ALTER TABLE "organization_branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_branches" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_branches_select_policy"
ON "organization_branches"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_MEMBERSHIP_LOOKUP'
      AND EXISTS (
        SELECT 1
        FROM public.organization_members m
        WHERE m.organization_id = organization_branches.organization_id
          AND m.user_id = public.medisphere_current_actor_id()
      )
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_INVITATION_LOOKUP'
      AND public.medisphere_current_actor_email() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.organization_invitations i
        WHERE i.organization_id = organization_branches.organization_id
          AND lower(i.email) = lower(public.medisphere_current_actor_email())
      )
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_branches_insert_policy"
ON "organization_branches"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_branches_update_policy"
ON "organization_branches"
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
);

CREATE POLICY "organization_branches_delete_policy"
ON "organization_branches"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

-- 11. ENABLE + FORCE ROW LEVEL SECURITY on organization_settings (strict tenant-only)
ALTER TABLE "organization_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_settings" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_settings_select_policy"
ON "organization_settings"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

CREATE POLICY "organization_settings_insert_policy"
ON "organization_settings"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
  AND "updated_by_user_id" = public.medisphere_current_actor_id()
);

CREATE POLICY "organization_settings_update_policy"
ON "organization_settings"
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

CREATE POLICY "organization_settings_delete_policy"
ON "organization_settings"
FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND public.medisphere_current_tenant_id() IS NOT NULL
  AND "tenant_id" = public.medisphere_current_tenant_id()
);

-- 12. ENABLE + FORCE ROW LEVEL SECURITY on organization_verification_events (append-only)
ALTER TABLE "organization_verification_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_verification_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "organization_verification_events_select_policy"
ON "organization_verification_events"
FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    (
      public.medisphere_current_tenant_id() IS NOT NULL
      AND "tenant_id" = public.medisphere_current_tenant_id()
    )
    OR (
      current_setting('app.actor_scope', true) = 'SELF_MEMBERSHIP_LOOKUP'
      AND EXISTS (
        SELECT 1
        FROM public.organization_onboarding_requests r
        WHERE r.id = organization_verification_events.onboarding_request_id
          AND r.applicant_user_id = public.medisphere_current_actor_id()
      )
    )
    OR current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
  )
);

CREATE POLICY "organization_verification_events_insert_policy"
ON "organization_verification_events"
FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND "reviewer_user_id" = public.medisphere_current_actor_id()
  AND (
    current_setting('app.actor_scope', true) IN ('PLATFORM_ADMIN', 'SYSTEM')
    OR (
      current_setting('app.actor_scope', true) = 'SELF_MEMBERSHIP_LOOKUP'
      AND EXISTS (
        SELECT 1
        FROM public.organization_onboarding_requests r
        WHERE r.id = organization_verification_events.onboarding_request_id
          AND r.applicant_user_id = public.medisphere_current_actor_id()
      )
    )
  )
);

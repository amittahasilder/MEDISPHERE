-- CreateEnum
CREATE TYPE "AccountLifecycleStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "PlatformAdminRole" AS ENUM ('NONE', 'PLATFORM_ADMIN', 'COMPLIANCE_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_AGENT');

-- CreateEnum
CREATE TYPE "SecurityEventSeverity" AS ENUM ('INFO', 'WARNING', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "SupportedLocale" AS ENUM ('EN_BD', 'BN_BD');

-- CreateEnum
CREATE TYPE "RegistrationIntent" AS ENUM ('PATIENT', 'DOCTOR', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "DoctorVerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "OrganizationOnboardingStatus" AS ENUM ('PENDING_VERIFICATION', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "RequestedOrganizationType" AS ENUM ('CLINIC', 'HOSPITAL', 'DIAGNOSTIC_CENTER', 'CORPORATE_HEALTH');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(160) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "image" VARCHAR(1024),
    "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
    "account_status" "AccountLifecycleStatus" NOT NULL DEFAULT 'ACTIVE',
    "platform_role" "PlatformAdminRole" NOT NULL DEFAULT 'NONE',
    "mfa_enforced" BOOLEAN NOT NULL DEFAULT false,
    "suspended_at" TIMESTAMPTZ(6),
    "suspended_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "mfa_verified_at" TIMESTAMPTZ(6),
    "ip_address" VARCHAR(128),
    "user_agent" VARCHAR(512),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "account_id" VARCHAR(255) NOT NULL,
    "provider_id" VARCHAR(80) NOT NULL,
    "access_token" TEXT,
    "refresh_token" TEXT,
    "id_token" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(6),
    "refresh_token_expires_at" TIMESTAMPTZ(6),
    "scope" VARCHAR(512),
    "password" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "identifier" VARCHAR(320) NOT NULL,
    "value" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "two_factors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "secret" TEXT NOT NULL,
    "backup_codes" TEXT NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "failed_verification_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "two_factors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(255) NOT NULL,
    "count" INTEGER NOT NULL,
    "last_request" BIGINT NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_rate_limit_buckets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "bucket_key" VARCHAR(255) NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "window_start" TIMESTAMPTZ(6) NOT NULL,
    "blocked_until" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "auth_rate_limit_buckets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "event_type" VARCHAR(80) NOT NULL,
    "severity" "SecurityEventSeverity" NOT NULL DEFAULT 'INFO',
    "ip_hash" VARCHAR(128),
    "user_agent" VARCHAR(512),
    "request_id" VARCHAR(128) NOT NULL,
    "metadata" JSONB,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "preferred_locale" "SupportedLocale" NOT NULL DEFAULT 'EN_BD',
    "registration_intent" "RegistrationIntent" NOT NULL DEFAULT 'PATIENT',
    "adult_confirmed_at" TIMESTAMPTZ(6),
    "phone_number" VARCHAR(32),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "doctor_applications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "bmdc_registration_number" VARCHAR(64),
    "specialty" VARCHAR(120),
    "verification_status" "DoctorVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "doctor_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_onboarding_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "applicant_user_id" UUID NOT NULL,
    "organization_name" VARCHAR(200) NOT NULL,
    "organization_type" "RequestedOrganizationType" NOT NULL,
    "status" "OrganizationOnboardingStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "organization_onboarding_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_account_status_idx" ON "users"("account_status");

-- CreateIndex
CREATE INDEX "users_platform_role_idx" ON "users"("platform_role");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_user_expires_idx" ON "sessions"("user_id", "expires_at");

-- CreateIndex
CREATE INDEX "sessions_user_revoked_idx" ON "sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_provider_account_unique" ON "accounts"("provider_id", "account_id");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE INDEX "verifications_expires_at_idx" ON "verifications"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "two_factors_user_id_unique" ON "two_factors"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "rate_limits_key_key" ON "rate_limits"("key");

-- CreateIndex
CREATE UNIQUE INDEX "auth_rate_limit_buckets_bucket_key_key" ON "auth_rate_limit_buckets"("bucket_key");

-- CreateIndex
CREATE INDEX "auth_rate_limit_buckets_action_updated_idx" ON "auth_rate_limit_buckets"("action", "updated_at");

-- CreateIndex
CREATE INDEX "auth_rate_limit_buckets_blocked_until_idx" ON "auth_rate_limit_buckets"("blocked_until");

-- CreateIndex
CREATE INDEX "security_events_user_occurred_idx" ON "security_events"("user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "security_events_type_occurred_idx" ON "security_events"("event_type", "occurred_at");

-- CreateIndex
CREATE INDEX "security_events_request_id_idx" ON "security_events"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_profiles_user_id_key" ON "user_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "doctor_applications_user_id_key" ON "doctor_applications"("user_id");

-- CreateIndex
CREATE INDEX "doctor_applications_status_idx" ON "doctor_applications"("verification_status");

-- CreateIndex
CREATE INDEX "org_onboarding_applicant_idx" ON "organization_onboarding_requests"("applicant_user_id");

-- CreateIndex
CREATE INDEX "org_onboarding_status_idx" ON "organization_onboarding_requests"("status");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "two_factors" ADD CONSTRAINT "two_factors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doctor_applications" ADD CONSTRAINT "doctor_applications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "organization_onboarding_requests" ADD CONSTRAINT "organization_onboarding_requests_applicant_user_id_fkey" FOREIGN KEY ("applicant_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 04 Identity & Security Hardening Constraints
-- =============================================================================

-- Case-insensitive unique email protection against duplicate accounts
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" (lower("email"));

-- Non-blank domain integrity checks
ALTER TABLE "users"
  ADD CONSTRAINT "users_name_not_blank" CHECK (length(trim("name")) > 0),
  ADD CONSTRAINT "users_email_not_blank" CHECK (length(trim("email")) > 0);

ALTER TABLE "organization_onboarding_requests"
  ADD CONSTRAINT "org_onboarding_name_not_blank" CHECK (length(trim("organization_name")) > 0);

ALTER TABLE "security_events"
  ADD CONSTRAINT "security_events_type_not_blank" CHECK (length(trim("event_type")) > 0),
  ADD CONSTRAINT "security_events_request_id_not_blank" CHECK (length(trim("request_id")) > 0);

-- Append-only immutability trigger on security_events (blocks UPDATE and DELETE unconditionally)
CREATE OR REPLACE FUNCTION public.medisphere_reject_security_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'security_events is strictly append-only; % operations are prohibited', TG_OP
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "security_events_immutable"
BEFORE UPDATE OR DELETE ON "security_events"
FOR EACH STATEMENT
EXECUTE FUNCTION public.medisphere_reject_security_event_mutation();

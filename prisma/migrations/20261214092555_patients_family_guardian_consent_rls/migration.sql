-- CreateEnum
CREATE TYPE "PatientSubjectType" AS ENUM ('SELF_MANAGED_ADULT', 'GUARDIAN_MANAGED_MINOR', 'DEPENDENT_SENIOR');

-- CreateEnum
CREATE TYPE "PatientAgeZone" AS ENUM ('KIDS', 'ADULT', 'SENIOR');

-- CreateEnum
CREATE TYPE "PatientProfileStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DECEASED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BiologicalSex" AS ENUM ('FEMALE', 'MALE', 'INTERSEX', 'PREFER_NOT_TO_SAY');

-- CreateEnum
CREATE TYPE "BloodGroup" AS ENUM ('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "FamilyGroupStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "FamilyMemberRole" AS ENUM ('FAMILY_OWNER', 'FAMILY_ADMIN', 'ADULT_MEMBER', 'MINOR_MEMBER', 'SENIOR_MEMBER');

-- CreateEnum
CREATE TYPE "FamilyMemberStatus" AS ENUM ('ACTIVE', 'INVITED', 'REMOVED');

-- CreateEnum
CREATE TYPE "FamilyInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GuardianRelationshipType" AS ENUM ('MOTHER', 'FATHER', 'LEGAL_GUARDIAN', 'COURT_APPOINTED');

-- CreateEnum
CREATE TYPE "GuardianVerificationStatus" AS ENUM ('PENDING_REVIEW', 'VERIFIED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GuardianAuthorityScope" AS ENUM ('FULL_PARENTAL', 'EMERGENCY_AND_CARE', 'VIEW_ONLY');

-- CreateEnum
CREATE TYPE "CaregiverRelationshipStatus" AS ENUM ('PENDING_CONSENT', 'ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "CaregiverScope" AS ENUM ('APPOINTMENTS_ONLY', 'EMERGENCY_CONTACT', 'CARE_COORDINATION', 'FULL_DELEGATED_VIEW');

-- CreateEnum
CREATE TYPE "ConsentGranteeType" AS ENUM ('USER', 'DOCTOR_USER', 'ORGANIZATION', 'CAREGIVER_USER');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('PROFILE_VIEW', 'EMERGENCY_PROFILE_VIEW', 'CARE_COORDINATION', 'CLINICAL_CONSULTATION', 'FAMILY_WELLNESS_SUMMARY');

-- CreateEnum
CREATE TYPE "ConsentGrantStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateTable
CREATE TABLE "patients" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "subject_type" "PatientSubjectType" NOT NULL,
    "age_zone" "PatientAgeZone" NOT NULL,
    "status" "PatientProfileStatus" NOT NULL DEFAULT 'ACTIVE',
    "full_name" VARCHAR(160) NOT NULL,
    "display_name" VARCHAR(120),
    "date_of_birth" DATE NOT NULL,
    "biological_sex" "BiologicalSex" NOT NULL DEFAULT 'PREFER_NOT_TO_SAY',
    "blood_group" "BloodGroup" NOT NULL DEFAULT 'UNKNOWN',
    "preferred_locale" VARCHAR(16) NOT NULL DEFAULT 'EN_BD',
    "phone" VARCHAR(32),
    "address_line" VARCHAR(320),
    "district" VARCHAR(100),
    "division" VARCHAR(100),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_emergency_contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "contact_name" VARCHAR(160) NOT NULL,
    "relationship" VARCHAR(80) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "alternate_phone" VARCHAR(32),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patient_emergency_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_baseline_profiles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "allergies_summary" VARCHAR(1000),
    "chronic_conditions_summary" VARCHAR(1000),
    "current_medications_summary" VARCHAR(1000),
    "emergency_notes" VARCHAR(1000),
    "last_reviewed_at" TIMESTAMPTZ(6),
    "updated_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patient_baseline_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(140) NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "status" "FamilyGroupStatus" NOT NULL DEFAULT 'ACTIVE',
    "max_members" INTEGER NOT NULL DEFAULT 6,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "family_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "family_group_id" UUID NOT NULL,
    "user_id" UUID,
    "patient_id" UUID,
    "role" "FamilyMemberRole" NOT NULL,
    "status" "FamilyMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "family_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "family_invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "family_group_id" UUID NOT NULL,
    "invited_email" VARCHAR(320) NOT NULL,
    "invited_role" "FamilyMemberRole" NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "status" "FamilyInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "invited_by_user_id" UUID NOT NULL,
    "accepted_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "family_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardian_relationships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "minor_patient_id" UUID NOT NULL,
    "guardian_user_id" UUID NOT NULL,
    "relationship_type" "GuardianRelationshipType" NOT NULL,
    "verification_status" "GuardianVerificationStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "authority_scope" "GuardianAuthorityScope" NOT NULL DEFAULT 'FULL_PARENTAL',
    "can_manage_profile" BOOLEAN NOT NULL DEFAULT true,
    "can_manage_consent" BOOLEAN NOT NULL DEFAULT true,
    "granted_by_user_id" UUID NOT NULL,
    "verified_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revocation_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "guardian_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "caregiver_relationships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "caregiver_user_id" UUID NOT NULL,
    "relationship_label" VARCHAR(100) NOT NULL,
    "status" "CaregiverRelationshipStatus" NOT NULL DEFAULT 'PENDING_CONSENT',
    "scope" "CaregiverScope" NOT NULL DEFAULT 'CARE_COORDINATION',
    "granted_by_user_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revocation_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "caregiver_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_consent_grants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "grantee_type" "ConsentGranteeType" NOT NULL,
    "grantee_user_id" UUID,
    "grantee_organization_id" UUID,
    "purpose" "ConsentPurpose" NOT NULL,
    "status" "ConsentGrantStatus" NOT NULL DEFAULT 'ACTIVE',
    "granted_by_user_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "revocation_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "patient_consent_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_access_audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "reason_code" VARCHAR(80) NOT NULL,
    "request_id" VARCHAR(128) NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_access_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "patients_user_id_key" ON "patients"("user_id");

-- CreateIndex
CREATE INDEX "patients_subject_age_zone_idx" ON "patients"("subject_type", "age_zone");

-- CreateIndex
CREATE INDEX "patients_status_idx" ON "patients"("status");

-- CreateIndex
CREATE INDEX "patients_created_by_idx" ON "patients"("created_by_user_id");

-- CreateIndex
CREATE INDEX "patient_emergency_contacts_patient_primary_idx" ON "patient_emergency_contacts"("patient_id", "is_primary");

-- CreateIndex
CREATE UNIQUE INDEX "patient_baseline_profiles_patient_id_key" ON "patient_baseline_profiles"("patient_id");

-- CreateIndex
CREATE INDEX "family_groups_owner_status_idx" ON "family_groups"("owner_user_id", "status");

-- CreateIndex
CREATE INDEX "family_members_group_status_idx" ON "family_members"("family_group_id", "status");

-- CreateIndex
CREATE INDEX "family_members_user_status_idx" ON "family_members"("user_id", "status");

-- CreateIndex
CREATE INDEX "family_members_patient_idx" ON "family_members"("patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "family_invitations_token_hash_key" ON "family_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "family_invitations_group_status_idx" ON "family_invitations"("family_group_id", "status");

-- CreateIndex
CREATE INDEX "family_invitations_email_status_idx" ON "family_invitations"("invited_email", "status");

-- CreateIndex
CREATE INDEX "guardian_relationships_guardian_status_idx" ON "guardian_relationships"("guardian_user_id", "verification_status");

-- CreateIndex
CREATE UNIQUE INDEX "guardian_relationships_minor_guardian_unique" ON "guardian_relationships"("minor_patient_id", "guardian_user_id");

-- CreateIndex
CREATE INDEX "caregiver_relationships_caregiver_status_idx" ON "caregiver_relationships"("caregiver_user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "caregiver_relationships_patient_caregiver_unique" ON "caregiver_relationships"("patient_id", "caregiver_user_id");

-- CreateIndex
CREATE INDEX "patient_consent_grants_patient_status_idx" ON "patient_consent_grants"("patient_id", "status", "purpose");

-- CreateIndex
CREATE INDEX "patient_consent_grants_grantee_user_idx" ON "patient_consent_grants"("grantee_user_id", "status");

-- CreateIndex
CREATE INDEX "patient_consent_grants_grantee_org_idx" ON "patient_consent_grants"("grantee_organization_id", "status");

-- CreateIndex
CREATE INDEX "patient_access_audit_patient_time_idx" ON "patient_access_audit_events"("patient_id", "occurred_at");

-- CreateIndex
CREATE INDEX "patient_access_audit_actor_time_idx" ON "patient_access_audit_events"("actor_user_id", "occurred_at");

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patients" ADD CONSTRAINT "patients_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_emergency_contacts" ADD CONSTRAINT "patient_emergency_contacts_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_baseline_profiles" ADD CONSTRAINT "patient_baseline_profiles_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_baseline_profiles" ADD CONSTRAINT "patient_baseline_profiles_updated_by_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_groups" ADD CONSTRAINT "family_groups_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_family_group_id_fkey" FOREIGN KEY ("family_group_id") REFERENCES "family_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_invitations" ADD CONSTRAINT "family_invitations_family_group_id_fkey" FOREIGN KEY ("family_group_id") REFERENCES "family_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_invitations" ADD CONSTRAINT "family_invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "family_invitations" ADD CONSTRAINT "family_invitations_accepted_by_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_minor_patient_id_fkey" FOREIGN KEY ("minor_patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_guardian_user_id_fkey" FOREIGN KEY ("guardian_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_relationships" ADD CONSTRAINT "caregiver_relationships_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_relationships" ADD CONSTRAINT "caregiver_relationships_caregiver_user_id_fkey" FOREIGN KEY ("caregiver_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_relationships" ADD CONSTRAINT "caregiver_relationships_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_grants" ADD CONSTRAINT "patient_consent_grants_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_grants" ADD CONSTRAINT "patient_consent_grants_grantee_user_id_fkey" FOREIGN KEY ("grantee_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_grants" ADD CONSTRAINT "patient_consent_grants_grantee_organization_id_fkey" FOREIGN KEY ("grantee_organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_grants" ADD CONSTRAINT "patient_consent_grants_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_access_audit_events" ADD CONSTRAINT "patient_access_audit_events_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_access_audit_events" ADD CONSTRAINT "patient_access_audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 07A: Domain CHECK Constraints, Append-Only Audit Trigger &
-- Deny-by-Default FORCE ROW LEVEL SECURITY
-- =============================================================================

-- 1. Patient Subject Identity & No Independent Minor Credentials
ALTER TABLE "patients"
  ADD CONSTRAINT "patients_full_name_not_blank" CHECK (length(trim("full_name")) > 0),
  ADD CONSTRAINT "patients_preferred_locale_valid" CHECK ("preferred_locale" IN ('EN_BD', 'BN_BD')),
  ADD CONSTRAINT "patients_dob_not_future" CHECK ("date_of_birth" <= CURRENT_DATE),
  ADD CONSTRAINT "patients_minor_no_auth_credentials" CHECK (
    ("subject_type" = 'GUARDIAN_MANAGED_MINOR' AND "user_id" IS NULL AND "age_zone" = 'KIDS')
    OR ("subject_type" = 'SELF_MANAGED_ADULT' AND "user_id" IS NOT NULL AND "age_zone" IN ('ADULT', 'SENIOR'))
    OR ("subject_type" = 'DEPENDENT_SENIOR' AND "age_zone" = 'SENIOR')
  );

-- 2. Emergency Contacts & Baseline Profiles Integrity
ALTER TABLE "patient_emergency_contacts"
  ADD CONSTRAINT "patient_emergency_contacts_name_not_blank" CHECK (length(trim("contact_name")) > 0),
  ADD CONSTRAINT "patient_emergency_contacts_phone_not_blank" CHECK (length(trim("phone")) >= 6);

-- 3. Family Groups, Members & Invitations Integrity
ALTER TABLE "family_groups"
  ADD CONSTRAINT "family_groups_name_not_blank" CHECK (length(trim("name")) > 0),
  ADD CONSTRAINT "family_groups_max_members_valid" CHECK ("max_members" >= 1 AND "max_members" <= 20);

ALTER TABLE "family_members"
  ADD CONSTRAINT "family_members_subject_present" CHECK ("user_id" IS NOT NULL OR "patient_id" IS NOT NULL);

CREATE UNIQUE INDEX "family_members_group_user_active_unique"
  ON "family_members" ("family_group_id", "user_id")
  WHERE "user_id" IS NOT NULL AND "status" <> 'REMOVED';

CREATE UNIQUE INDEX "family_members_group_patient_active_unique"
  ON "family_members" ("family_group_id", "patient_id")
  WHERE "patient_id" IS NOT NULL AND "status" <> 'REMOVED';

ALTER TABLE "family_invitations"
  ADD CONSTRAINT "family_invitations_email_not_blank" CHECK (length(trim("invited_email")) > 3),
  ADD CONSTRAINT "family_invitations_expiry_after_create" CHECK ("expires_at" > "created_at");

-- 4. Guardian, Caregiver & Consent Integrity Constraints
ALTER TABLE "guardian_relationships"
  ADD CONSTRAINT "guardian_relationships_revoked_consistent" CHECK (
    ("verification_status" = 'REVOKED' AND "revoked_at" IS NOT NULL)
    OR ("verification_status" <> 'REVOKED' AND "revoked_at" IS NULL)
  ),
  ADD CONSTRAINT "guardian_relationships_verified_consistent" CHECK (
    "verification_status" <> 'VERIFIED' OR "verified_at" IS NOT NULL
  );

ALTER TABLE "caregiver_relationships"
  ADD CONSTRAINT "caregiver_relationships_revoked_consistent" CHECK (
    ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL)
    OR ("status" <> 'REVOKED' AND "revoked_at" IS NULL)
  );

ALTER TABLE "patient_consent_grants"
  ADD CONSTRAINT "patient_consent_grants_grantee_valid" CHECK (
    ("grantee_type" IN ('USER', 'DOCTOR_USER', 'CAREGIVER_USER') AND "grantee_user_id" IS NOT NULL AND "grantee_organization_id" IS NULL)
    OR ("grantee_type" = 'ORGANIZATION' AND "grantee_organization_id" IS NOT NULL AND "grantee_user_id" IS NULL)
  ),
  ADD CONSTRAINT "patient_consent_grants_revoked_consistent" CHECK (
    ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL)
    OR ("status" <> 'REVOKED' AND "revoked_at" IS NULL)
  ),
  ADD CONSTRAINT "patient_consent_grants_expiry_valid" CHECK (
    "expires_at" IS NULL OR "expires_at" > "granted_at"
  );

-- 5. Append-Only Immutability Trigger on patient_access_audit_events
CREATE OR REPLACE FUNCTION public.medisphere_block_patient_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'patient_access_audit_events is append-only and cannot be modified or deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "patient_access_audit_events_immutable"
  BEFORE UPDATE OR DELETE ON "patient_access_audit_events"
  FOR EACH ROW
  EXECUTE FUNCTION public.medisphere_block_patient_audit_mutation();

-- 6. ENABLE + FORCE ROW LEVEL SECURITY (Deny-by-Default ReBAC)
-- CRITICAL PRIVACY INVARIANTS:
-- - Missing app.actor_user_id => 0 rows visible, all writes denied.
-- - PLATFORM_ADMIN is EXPLICITLY EXCLUDED from automatic access to private
--   patient profiles, emergency contacts, and baseline health summaries.
-- - Family membership (family_members) NEVER appears in patient/baseline RLS.

-- 6a. patients
ALTER TABLE "patients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patients" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patients_select_policy"
ON "patients" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR (
      "user_id" = public.medisphere_current_actor_id()
      AND current_setting('app.actor_scope', true) IN ('PATIENT', 'DOCTOR')
    )
    OR EXISTS (
      SELECT 1 FROM public.guardian_relationships gr
      WHERE gr.minor_patient_id = patients.id
        AND gr.guardian_user_id = public.medisphere_current_actor_id()
        AND gr.verification_status = 'VERIFIED'
        AND gr.revoked_at IS NULL
        AND (gr.expires_at IS NULL OR gr.expires_at > now())
    )
    OR EXISTS (
      SELECT 1 FROM public.patient_consent_grants cg
      WHERE cg.patient_id = patients.id
        AND cg.grantee_user_id = public.medisphere_current_actor_id()
        AND cg.status = 'ACTIVE'
        AND cg.revoked_at IS NULL
        AND (cg.expires_at IS NULL OR cg.expires_at > now())
    )
  )
);

CREATE POLICY "patients_insert_policy"
ON "patients" FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR (
      "created_by_user_id" = public.medisphere_current_actor_id()
      AND (
        ("subject_type" = 'SELF_MANAGED_ADULT' AND "user_id" = public.medisphere_current_actor_id())
        OR ("subject_type" IN ('GUARDIAN_MANAGED_MINOR', 'DEPENDENT_SENIOR') AND "user_id" IS NULL)
      )
    )
  )
);

CREATE POLICY "patients_update_policy"
ON "patients" FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.guardian_relationships gr
      WHERE gr.minor_patient_id = patients.id
        AND gr.guardian_user_id = public.medisphere_current_actor_id()
        AND gr.verification_status = 'VERIFIED'
        AND gr.can_manage_profile = true
        AND gr.revoked_at IS NULL
        AND (gr.expires_at IS NULL OR gr.expires_at > now())
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.guardian_relationships gr
      WHERE gr.minor_patient_id = patients.id
        AND gr.guardian_user_id = public.medisphere_current_actor_id()
        AND gr.verification_status = 'VERIFIED'
        AND gr.can_manage_profile = true
        AND gr.revoked_at IS NULL
        AND (gr.expires_at IS NULL OR gr.expires_at > now())
    )
  )
);

CREATE POLICY "patients_delete_system_policy"
ON "patients" FOR DELETE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) = 'SYSTEM'
);

-- 6b. patient_emergency_contacts
ALTER TABLE "patient_emergency_contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_emergency_contacts" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patient_emergency_contacts_select_policy"
ON "patient_emergency_contacts" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_emergency_contacts.patient_id
    )
  )
);

CREATE POLICY "patient_emergency_contacts_write_policy"
ON "patient_emergency_contacts" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_emergency_contacts.patient_id
        AND (
          p.user_id = public.medisphere_current_actor_id()
          OR EXISTS (
            SELECT 1 FROM public.guardian_relationships gr
            WHERE gr.minor_patient_id = p.id
              AND gr.guardian_user_id = public.medisphere_current_actor_id()
              AND gr.verification_status = 'VERIFIED'
              AND gr.can_manage_profile = true
              AND gr.revoked_at IS NULL
              AND (gr.expires_at IS NULL OR gr.expires_at > now())
          )
        )
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_emergency_contacts.patient_id
        AND (
          p.user_id = public.medisphere_current_actor_id()
          OR EXISTS (
            SELECT 1 FROM public.guardian_relationships gr
            WHERE gr.minor_patient_id = p.id
              AND gr.guardian_user_id = public.medisphere_current_actor_id()
              AND gr.verification_status = 'VERIFIED'
              AND gr.can_manage_profile = true
              AND gr.revoked_at IS NULL
              AND (gr.expires_at IS NULL OR gr.expires_at > now())
          )
        )
    )
  )
);

-- 6c. patient_baseline_profiles (NEVER visible to PLATFORM_ADMIN or family_members!)
ALTER TABLE "patient_baseline_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_baseline_profiles" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patient_baseline_profiles_select_policy"
ON "patient_baseline_profiles" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_baseline_profiles.patient_id
        AND (
          p.user_id = public.medisphere_current_actor_id()
          OR EXISTS (
            SELECT 1 FROM public.guardian_relationships gr
            WHERE gr.minor_patient_id = p.id
              AND gr.guardian_user_id = public.medisphere_current_actor_id()
              AND gr.verification_status = 'VERIFIED'
              AND gr.revoked_at IS NULL
              AND (gr.expires_at IS NULL OR gr.expires_at > now())
          )
          OR EXISTS (
            SELECT 1 FROM public.patient_consent_grants cg
            WHERE cg.patient_id = p.id
              AND cg.grantee_user_id = public.medisphere_current_actor_id()
              AND cg.status = 'ACTIVE'
              AND cg.revoked_at IS NULL
              AND cg.purpose IN ('EMERGENCY_PROFILE_VIEW', 'CARE_COORDINATION', 'CLINICAL_CONSULTATION')
              AND (cg.expires_at IS NULL OR cg.expires_at > now())
          )
        )
    )
  )
);

CREATE POLICY "patient_baseline_profiles_write_policy"
ON "patient_baseline_profiles" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_baseline_profiles.patient_id
        AND (
          p.user_id = public.medisphere_current_actor_id()
          OR EXISTS (
            SELECT 1 FROM public.guardian_relationships gr
            WHERE gr.minor_patient_id = p.id
              AND gr.guardian_user_id = public.medisphere_current_actor_id()
              AND gr.verification_status = 'VERIFIED'
              AND gr.can_manage_profile = true
              AND gr.revoked_at IS NULL
              AND (gr.expires_at IS NULL OR gr.expires_at > now())
          )
        )
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_baseline_profiles.patient_id
        AND (
          p.user_id = public.medisphere_current_actor_id()
          OR EXISTS (
            SELECT 1 FROM public.guardian_relationships gr
            WHERE gr.minor_patient_id = p.id
              AND gr.guardian_user_id = public.medisphere_current_actor_id()
              AND gr.verification_status = 'VERIFIED'
              AND gr.can_manage_profile = true
              AND gr.revoked_at IS NULL
              AND (gr.expires_at IS NULL OR gr.expires_at > now())
          )
        )
    )
  )
);

-- 6d. family_groups, family_members, family_invitations
ALTER TABLE "family_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "family_groups" FORCE ROW LEVEL SECURITY;

CREATE POLICY "family_groups_select_policy"
ON "family_groups" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "owner_user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.family_members fm
      WHERE fm.family_group_id = family_groups.id
        AND fm.user_id = public.medisphere_current_actor_id()
        AND fm.status = 'ACTIVE'
    )
  )
);

CREATE POLICY "family_groups_write_policy"
ON "family_groups" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "owner_user_id" = public.medisphere_current_actor_id()
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "owner_user_id" = public.medisphere_current_actor_id()
  )
);

ALTER TABLE "family_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "family_members" FORCE ROW LEVEL SECURITY;

CREATE POLICY "family_members_select_policy"
ON "family_members" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.family_groups fg
      WHERE fg.id = family_members.family_group_id
        AND fg.owner_user_id = public.medisphere_current_actor_id()
    )
  )
);

CREATE POLICY "family_members_write_policy"
ON "family_members" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.family_groups fg
      WHERE fg.id = family_members.family_group_id
        AND fg.owner_user_id = public.medisphere_current_actor_id()
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.family_groups fg
      WHERE fg.id = family_members.family_group_id
        AND fg.owner_user_id = public.medisphere_current_actor_id()
    )
  )
);

ALTER TABLE "family_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "family_invitations" FORCE ROW LEVEL SECURITY;

CREATE POLICY "family_invitations_select_policy"
ON "family_invitations" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "invited_by_user_id" = public.medisphere_current_actor_id()
    OR (
      current_setting('app.actor_email', true) IS NOT NULL
      AND lower("invited_email") = lower(current_setting('app.actor_email', true))
    )
  )
);

CREATE POLICY "family_invitations_write_policy"
ON "family_invitations" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "invited_by_user_id" = public.medisphere_current_actor_id()
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "invited_by_user_id" = public.medisphere_current_actor_id()
  )
);

-- 6e. guardian_relationships, caregiver_relationships, patient_consent_grants
-- (Non-recursive policies: do NOT query `patients` inside these policies)
ALTER TABLE "guardian_relationships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guardian_relationships" FORCE ROW LEVEL SECURITY;

CREATE POLICY "guardian_relationships_select_policy"
ON "guardian_relationships" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
    OR "guardian_user_id" = public.medisphere_current_actor_id()
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
  )
);

CREATE POLICY "guardian_relationships_write_policy"
ON "guardian_relationships" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
);

ALTER TABLE "caregiver_relationships" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "caregiver_relationships" FORCE ROW LEVEL SECURITY;

CREATE POLICY "caregiver_relationships_select_policy"
ON "caregiver_relationships" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "caregiver_user_id" = public.medisphere_current_actor_id()
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
  )
);

CREATE POLICY "caregiver_relationships_write_policy"
ON "caregiver_relationships" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
  )
);

ALTER TABLE "patient_consent_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_consent_grants" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patient_consent_grants_select_policy"
ON "patient_consent_grants" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
    OR "grantee_user_id" = public.medisphere_current_actor_id()
  )
);

CREATE POLICY "patient_consent_grants_write_policy"
ON "patient_consent_grants" FOR ALL
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "granted_by_user_id" = public.medisphere_current_actor_id()
  )
);

-- 6f. patient_access_audit_events (append-only, SYSTEM/PLATFORM_ADMIN read)
ALTER TABLE "patient_access_audit_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_access_audit_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patient_access_audit_events_select_policy"
ON "patient_access_audit_events" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
    OR "actor_user_id" = public.medisphere_current_actor_id()
  )
);

CREATE POLICY "patient_access_audit_events_insert_policy"
ON "patient_access_audit_events" FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
    OR "actor_user_id" = public.medisphere_current_actor_id()
  )
);

-- CreateEnum
CREATE TYPE "CaregiverInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BaselineReportingStatus" AS ENUM ('UNKNOWN', 'NONE_REPORTED', 'PATIENT_REPORTED');

-- AlterEnum
ALTER TYPE "CaregiverRelationshipStatus" ADD VALUE 'SUSPENDED';

-- AlterTable
ALTER TABLE "caregiver_relationships" ADD COLUMN     "suspended_at" TIMESTAMPTZ(6),
ADD COLUMN     "suspension_reason" VARCHAR(500);

-- AlterTable
ALTER TABLE "patient_baseline_profiles" ADD COLUMN     "allergies_status" "BaselineReportingStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "blood_group_status" "BaselineReportingStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "conditions_status" "BaselineReportingStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "medications_status" "BaselineReportingStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "notes_status" "BaselineReportingStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "provenance_label" VARCHAR(64) NOT NULL DEFAULT 'PATIENT_REPORTED_UNVERIFIED';

-- AlterTable
ALTER TABLE "patient_consent_grants" ADD COLUMN     "allowed_categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "caregiver_relationship_id" UUID;

-- CreateTable
CREATE TABLE "patient_baseline_history_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "changed_categories" TEXT[],
    "provenance_label" VARCHAR(64) NOT NULL DEFAULT 'PATIENT_REPORTED_UNVERIFIED',
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_baseline_history_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "caregiver_invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "patient_id" UUID NOT NULL,
    "invited_email" VARCHAR(320) NOT NULL,
    "relationship_label" VARCHAR(100) NOT NULL,
    "proposed_scope" "CaregiverScope" NOT NULL DEFAULT 'CARE_COORDINATION',
    "token_hash" VARCHAR(128) NOT NULL,
    "status" "CaregiverInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "invited_by_user_id" UUID NOT NULL,
    "accepted_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "caregiver_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "caregiver_relationship_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "caregiver_relationship_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "event_type" VARCHAR(64) NOT NULL,
    "from_status" "CaregiverRelationshipStatus",
    "to_status" "CaregiverRelationshipStatus",
    "reason" VARCHAR(500),
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "caregiver_relationship_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_consent_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "consent_grant_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "event_type" VARCHAR(64) NOT NULL,
    "from_status" "ConsentGrantStatus",
    "to_status" "ConsentGrantStatus",
    "reason" VARCHAR(500),
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_consent_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "patient_baseline_history_patient_time_idx" ON "patient_baseline_history_events"("patient_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "caregiver_invitations_token_hash_key" ON "caregiver_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "caregiver_invitations_patient_status_idx" ON "caregiver_invitations"("patient_id", "status");

-- CreateIndex
CREATE INDEX "caregiver_invitations_email_status_idx" ON "caregiver_invitations"("invited_email", "status");

-- CreateIndex
CREATE INDEX "caregiver_relationship_events_rel_time_idx" ON "caregiver_relationship_events"("caregiver_relationship_id", "occurred_at");

-- CreateIndex
CREATE INDEX "patient_consent_events_grant_time_idx" ON "patient_consent_events"("consent_grant_id", "occurred_at");

-- CreateIndex
CREATE INDEX "patient_consent_grants_caregiver_rel_idx" ON "patient_consent_grants"("caregiver_relationship_id");

-- AddForeignKey
ALTER TABLE "patient_baseline_history_events" ADD CONSTRAINT "patient_baseline_history_events_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_baseline_history_events" ADD CONSTRAINT "patient_baseline_history_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_invitations" ADD CONSTRAINT "caregiver_invitations_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_invitations" ADD CONSTRAINT "caregiver_invitations_invited_by_user_id_fkey" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_invitations" ADD CONSTRAINT "caregiver_invitations_accepted_by_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_relationship_events" ADD CONSTRAINT "caregiver_relationship_events_caregiver_relationship_id_fkey" FOREIGN KEY ("caregiver_relationship_id") REFERENCES "caregiver_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "caregiver_relationship_events" ADD CONSTRAINT "caregiver_relationship_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_grants" ADD CONSTRAINT "patient_consent_grants_caregiver_relationship_id_fkey" FOREIGN KEY ("caregiver_relationship_id") REFERENCES "caregiver_relationships"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_events" ADD CONSTRAINT "patient_consent_events_consent_grant_id_fkey" FOREIGN KEY ("consent_grant_id") REFERENCES "patient_consent_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patient_consent_events" ADD CONSTRAINT "patient_consent_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 07D: Caregiver Invitations, Consent Scopes, Baseline
-- Provenance Constraints, Append-Only Triggers & Upgraded FORCE RLS
-- =============================================================================

-- 1. Domain Integrity CHECK Constraints
ALTER TABLE "caregiver_relationships"
  ADD CONSTRAINT "caregiver_relationships_suspended_consistent" CHECK (
    ("status" = 'SUSPENDED' AND "suspended_at" IS NOT NULL)
    OR ("status" <> 'SUSPENDED' AND "suspended_at" IS NULL)
  );

ALTER TABLE "caregiver_invitations"
  ADD CONSTRAINT "caregiver_invitations_email_not_blank" CHECK (length(trim("invited_email")) > 3),
  ADD CONSTRAINT "caregiver_invitations_expiry_after_create" CHECK ("expires_at" > "created_at");

ALTER TABLE "patient_baseline_profiles"
  ADD CONSTRAINT "patient_baseline_provenance_never_clinician" CHECK (
    "provenance_label" = 'PATIENT_REPORTED_UNVERIFIED'
  );

-- 2. Append-Only Immutability Triggers (ERRCODE 42501)
CREATE OR REPLACE FUNCTION public.medisphere_block_step07d_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Patient caregiver/consent/baseline history table % is append-only and cannot be modified or deleted.', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "caregiver_relationship_events_immutable"
  BEFORE UPDATE OR DELETE ON "caregiver_relationship_events"
  FOR EACH ROW
  EXECUTE FUNCTION public.medisphere_block_step07d_history_mutation();

CREATE TRIGGER "patient_consent_events_immutable"
  BEFORE UPDATE OR DELETE ON "patient_consent_events"
  FOR EACH ROW
  EXECUTE FUNCTION public.medisphere_block_step07d_history_mutation();

CREATE TRIGGER "patient_baseline_history_events_immutable"
  BEFORE UPDATE OR DELETE ON "patient_baseline_history_events"
  FOR EACH ROW
  EXECUTE FUNCTION public.medisphere_block_step07d_history_mutation();

-- 3. FORCE RLS on New STEP 07D Tables
ALTER TABLE "caregiver_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "caregiver_invitations" FORCE ROW LEVEL SECURITY;

CREATE POLICY "caregiver_invitations_select_policy"
ON "caregiver_invitations" FOR SELECT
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

CREATE POLICY "caregiver_invitations_write_policy"
ON "caregiver_invitations" FOR ALL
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

ALTER TABLE "caregiver_relationship_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "caregiver_relationship_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "caregiver_relationship_events_select_policy"
ON "caregiver_relationship_events" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "actor_user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.caregiver_relationships cr
      WHERE cr.id = caregiver_relationship_events.caregiver_relationship_id
        AND (
          cr.caregiver_user_id = public.medisphere_current_actor_id()
          OR cr.granted_by_user_id = public.medisphere_current_actor_id()
        )
    )
  )
);

CREATE POLICY "caregiver_relationship_events_insert_policy"
ON "caregiver_relationship_events" FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) = 'SYSTEM'
);

ALTER TABLE "patient_consent_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_consent_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patient_consent_events_select_policy"
ON "patient_consent_events" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "actor_user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.patient_consent_grants cg
      WHERE cg.id = patient_consent_events.consent_grant_id
        AND (
          cg.granted_by_user_id = public.medisphere_current_actor_id()
          OR cg.grantee_user_id = public.medisphere_current_actor_id()
        )
    )
  )
);

CREATE POLICY "patient_consent_events_insert_policy"
ON "patient_consent_events" FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) = 'SYSTEM'
);

ALTER TABLE "patient_baseline_history_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "patient_baseline_history_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "patient_baseline_history_events_select_policy"
ON "patient_baseline_history_events" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_baseline_history_events.patient_id
    )
  )
);

CREATE POLICY "patient_baseline_history_events_insert_policy"
ON "patient_baseline_history_events" FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR EXISTS (
      SELECT 1 FROM public.patients p
      WHERE p.id = patient_baseline_history_events.patient_id
        AND p.user_id = public.medisphere_current_actor_id()
    )
  )
);

-- 4. Upgrade patients & patient_baseline_profiles FORCE RLS so CAREGIVER_USER
--    consent grants ALSO require an ACTIVE, non-suspended, non-revoked,
--    non-expired caregiver_relationships row at the PostgreSQL boundary!

DROP POLICY IF EXISTS "patients_select_policy" ON "patients";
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
    OR (
      "subject_type" = 'GUARDIAN_MANAGED_MINOR'
      AND age(CURRENT_DATE, "date_of_birth") < INTERVAL '18 years'
      AND EXISTS (
        SELECT 1 FROM public.guardian_relationships gr
        WHERE gr.minor_patient_id = patients.id
          AND gr.guardian_user_id = public.medisphere_current_actor_id()
          AND gr.verification_status = 'VERIFIED'
          AND gr.is_disputed = false
          AND gr.revoked_at IS NULL
          AND (gr.expires_at IS NULL OR gr.expires_at > now())
      )
    )
    OR EXISTS (
      SELECT 1 FROM public.patient_consent_grants cg
      WHERE cg.patient_id = patients.id
        AND cg.grantee_user_id = public.medisphere_current_actor_id()
        AND cg.status = 'ACTIVE'
        AND cg.revoked_at IS NULL
        AND (cg.expires_at IS NULL OR cg.expires_at > now())
        AND (
          cg.grantee_type <> 'CAREGIVER_USER'
          OR EXISTS (
            SELECT 1 FROM public.caregiver_relationships cr
            WHERE cr.patient_id = patients.id
              AND cr.caregiver_user_id = public.medisphere_current_actor_id()
              AND cr.status = 'ACTIVE'
              AND cr.revoked_at IS NULL
              AND cr.suspended_at IS NULL
              AND (cr.expires_at IS NULL OR cr.expires_at > now())
          )
        )
    )
  )
);

DROP POLICY IF EXISTS "patient_baseline_profiles_select_policy" ON "patient_baseline_profiles";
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
          OR (
            p.subject_type = 'GUARDIAN_MANAGED_MINOR'
            AND age(CURRENT_DATE, p.date_of_birth) < INTERVAL '18 years'
            AND EXISTS (
              SELECT 1 FROM public.guardian_relationships gr
              WHERE gr.minor_patient_id = p.id
                AND gr.guardian_user_id = public.medisphere_current_actor_id()
                AND gr.verification_status = 'VERIFIED'
                AND gr.is_disputed = false
                AND gr.revoked_at IS NULL
                AND (gr.expires_at IS NULL OR gr.expires_at > now())
            )
          )
          OR EXISTS (
            SELECT 1 FROM public.patient_consent_grants cg
            WHERE cg.patient_id = p.id
              AND cg.grantee_user_id = public.medisphere_current_actor_id()
              AND cg.status = 'ACTIVE'
              AND cg.revoked_at IS NULL
              AND cg.purpose IN ('EMERGENCY_PROFILE_VIEW', 'CARE_COORDINATION', 'CLINICAL_CONSULTATION')
              AND (cg.expires_at IS NULL OR cg.expires_at > now())
              AND (
                cg.grantee_type <> 'CAREGIVER_USER'
                OR EXISTS (
                  SELECT 1 FROM public.caregiver_relationships cr
                  WHERE cr.patient_id = p.id
                    AND cr.caregiver_user_id = public.medisphere_current_actor_id()
                    AND cr.status = 'ACTIVE'
                    AND cr.revoked_at IS NULL
                    AND cr.suspended_at IS NULL
                    AND (cr.expires_at IS NULL OR cr.expires_at > now())
                )
              )
          )
        )
    )
  )
);

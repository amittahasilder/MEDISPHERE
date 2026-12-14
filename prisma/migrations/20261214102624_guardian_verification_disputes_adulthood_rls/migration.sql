-- CreateEnum
CREATE TYPE "AdulthoodTransitionStatus" AS ENUM ('NOT_APPLICABLE', 'ELIGIBLE_PENDING_REVIEW', 'LINKING_REQUESTED', 'TRANSITIONED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "GuardianVerificationStatus" ADD VALUE 'ADDITIONAL_INFO_REQUIRED';
ALTER TYPE "GuardianVerificationStatus" ADD VALUE 'REJECTED';
ALTER TYPE "GuardianVerificationStatus" ADD VALUE 'SUSPENDED';

-- AlterTable
ALTER TABLE "guardian_relationships" ADD COLUMN     "dispute_reason" VARCHAR(500),
ADD COLUMN     "disputed_at" TIMESTAMPTZ(6),
ADD COLUMN     "is_disputed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "review_note" VARCHAR(500),
ADD COLUMN     "reviewed_by_user_id" UUID,
ADD COLUMN     "verification_evidence_note" VARCHAR(500);

-- AlterTable
ALTER TABLE "patients" ADD COLUMN     "adulthood_transition_status" "AdulthoodTransitionStatus" NOT NULL DEFAULT 'NOT_APPLICABLE';

-- CreateTable
CREATE TABLE "guardian_verification_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "guardian_relationship_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "event_type" VARCHAR(64) NOT NULL,
    "from_status" "GuardianVerificationStatus",
    "to_status" "GuardianVerificationStatus",
    "reason" VARCHAR(500),
    "request_id" VARCHAR(128) NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guardian_verification_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guardian_verification_events_rel_time_idx" ON "guardian_verification_events"("guardian_relationship_id", "occurred_at");

-- AddForeignKey
ALTER TABLE "guardian_relationships" ADD CONSTRAINT "guardian_relationships_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_verification_events" ADD CONSTRAINT "guardian_verification_events_guardian_relationship_id_fkey" FOREIGN KEY ("guardian_relationship_id") REFERENCES "guardian_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardian_verification_events" ADD CONSTRAINT "guardian_verification_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =============================================================================
-- MediSphere STEP 07C: Guardian Verification Events Immutability, Dispute
-- Fail-Closed & Calendar-Aware Adulthood Transition FORCE RLS Enforcement
-- =============================================================================

-- 1. Dispute consistency constraint
ALTER TABLE "guardian_relationships"
  ADD CONSTRAINT "guardian_relationships_dispute_consistent" CHECK (
    ("is_disputed" = false AND "disputed_at" IS NULL)
    OR ("is_disputed" = true AND "disputed_at" IS NOT NULL)
  );

-- 2. Append-only immutability trigger on guardian_verification_events
CREATE OR REPLACE FUNCTION public.medisphere_block_guardian_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'guardian_verification_events is append-only and cannot be modified or deleted.'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER "guardian_verification_events_immutable"
  BEFORE UPDATE OR DELETE ON "guardian_verification_events"
  FOR EACH ROW
  EXECUTE FUNCTION public.medisphere_block_guardian_event_mutation();

-- 3. FORCE RLS on guardian_verification_events
ALTER TABLE "guardian_verification_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guardian_verification_events" FORCE ROW LEVEL SECURITY;

CREATE POLICY "guardian_verification_events_select_policy"
ON "guardian_verification_events" FOR SELECT
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
    OR "actor_user_id" = public.medisphere_current_actor_id()
    OR EXISTS (
      SELECT 1 FROM public.guardian_relationships gr
      WHERE gr.id = guardian_verification_events.guardian_relationship_id
        AND (
          gr.guardian_user_id = public.medisphere_current_actor_id()
          OR gr.granted_by_user_id = public.medisphere_current_actor_id()
        )
    )
  )
);

CREATE POLICY "guardian_verification_events_insert_policy"
ON "guardian_verification_events" FOR INSERT
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND current_setting('app.actor_scope', true) IN ('SYSTEM', 'PLATFORM_ADMIN')
);

-- 4. Upgrade patients, patient_emergency_contacts, and patient_baseline_profiles
--    FORCE RLS policies so minor guardian access automatically FAILS CLOSED when:
--      a) guardian relationship is disputed (`gr.is_disputed = true`), OR
--      b) subject has reached adulthood (`age(CURRENT_DATE, p.date_of_birth) >= INTERVAL '18 years'`),
--    even when no background scheduler has run!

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
    )
  )
);

DROP POLICY IF EXISTS "patients_update_policy" ON "patients";
CREATE POLICY "patients_update_policy"
ON "patients" FOR UPDATE
USING (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "user_id" = public.medisphere_current_actor_id()
    OR (
      "subject_type" = 'GUARDIAN_MANAGED_MINOR'
      AND age(CURRENT_DATE, "date_of_birth") < INTERVAL '18 years'
      AND EXISTS (
        SELECT 1 FROM public.guardian_relationships gr
        WHERE gr.minor_patient_id = patients.id
          AND gr.guardian_user_id = public.medisphere_current_actor_id()
          AND gr.verification_status = 'VERIFIED'
          AND gr.is_disputed = false
          AND gr.can_manage_profile = true
          AND gr.revoked_at IS NULL
          AND (gr.expires_at IS NULL OR gr.expires_at > now())
      )
    )
  )
)
WITH CHECK (
  public.medisphere_current_actor_id() IS NOT NULL
  AND (
    current_setting('app.actor_scope', true) = 'SYSTEM'
    OR "user_id" = public.medisphere_current_actor_id()
    OR (
      "subject_type" = 'GUARDIAN_MANAGED_MINOR'
      AND age(CURRENT_DATE, "date_of_birth") < INTERVAL '18 years'
      AND EXISTS (
        SELECT 1 FROM public.guardian_relationships gr
        WHERE gr.minor_patient_id = patients.id
          AND gr.guardian_user_id = public.medisphere_current_actor_id()
          AND gr.verification_status = 'VERIFIED'
          AND gr.is_disputed = false
          AND gr.can_manage_profile = true
          AND gr.revoked_at IS NULL
          AND (gr.expires_at IS NULL OR gr.expires_at > now())
      )
    )
  )
);

DROP POLICY IF EXISTS "patient_emergency_contacts_write_policy" ON "patient_emergency_contacts";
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
          OR (
            p.subject_type = 'GUARDIAN_MANAGED_MINOR'
            AND age(CURRENT_DATE, p.date_of_birth) < INTERVAL '18 years'
            AND EXISTS (
              SELECT 1 FROM public.guardian_relationships gr
              WHERE gr.minor_patient_id = p.id
                AND gr.guardian_user_id = public.medisphere_current_actor_id()
                AND gr.verification_status = 'VERIFIED'
                AND gr.is_disputed = false
                AND gr.can_manage_profile = true
                AND gr.revoked_at IS NULL
                AND (gr.expires_at IS NULL OR gr.expires_at > now())
            )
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
          OR (
            p.subject_type = 'GUARDIAN_MANAGED_MINOR'
            AND age(CURRENT_DATE, p.date_of_birth) < INTERVAL '18 years'
            AND EXISTS (
              SELECT 1 FROM public.guardian_relationships gr
              WHERE gr.minor_patient_id = p.id
                AND gr.guardian_user_id = public.medisphere_current_actor_id()
                AND gr.verification_status = 'VERIFIED'
                AND gr.is_disputed = false
                AND gr.can_manage_profile = true
                AND gr.revoked_at IS NULL
                AND (gr.expires_at IS NULL OR gr.expires_at > now())
            )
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
          )
        )
    )
  )
);

DROP POLICY IF EXISTS "patient_baseline_profiles_write_policy" ON "patient_baseline_profiles";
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
          OR (
            p.subject_type = 'GUARDIAN_MANAGED_MINOR'
            AND age(CURRENT_DATE, p.date_of_birth) < INTERVAL '18 years'
            AND EXISTS (
              SELECT 1 FROM public.guardian_relationships gr
              WHERE gr.minor_patient_id = p.id
                AND gr.guardian_user_id = public.medisphere_current_actor_id()
                AND gr.verification_status = 'VERIFIED'
                AND gr.is_disputed = false
                AND gr.can_manage_profile = true
                AND gr.revoked_at IS NULL
                AND (gr.expires_at IS NULL OR gr.expires_at > now())
            )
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
          OR (
            p.subject_type = 'GUARDIAN_MANAGED_MINOR'
            AND age(CURRENT_DATE, p.date_of_birth) < INTERVAL '18 years'
            AND EXISTS (
              SELECT 1 FROM public.guardian_relationships gr
              WHERE gr.minor_patient_id = p.id
                AND gr.guardian_user_id = public.medisphere_current_actor_id()
                AND gr.verification_status = 'VERIFIED'
                AND gr.is_disputed = false
                AND gr.can_manage_profile = true
                AND gr.revoked_at IS NULL
                AND (gr.expires_at IS NULL OR gr.expires_at > now())
            )
          )
        )
    )
  )
);

# MediSphere — Patient Privacy, Guardian Authority & Consent Policy (STEP 07A)

## Core Non-Negotiable Invariants
1. **No Independent Minor Registration:** Anyone under 18 (`deriveAgeZoneFromDob(dob) === "KIDS"`) is rejected by `assertEligibleForSelfRegistration` and blocked at the database layer by `patients_minor_no_auth_credentials` (`subject_type = 'GUARDIAN_MANAGED_MINOR'` requires `user_id IS NULL`).
2. **Family Membership Never Grants Medical Access:** Joining a `family_groups` workspace (`family_members`) never grants RLS visibility or ReBAC permission to view another member's `patients`, `patient_baseline_profiles`, or `patient_emergency_contacts` records.
3. **Platform Administrators Excluded from Default Clinical/Baseline Access:** PostgreSQL `FORCE ROW LEVEL SECURITY` on `patients`, `patient_emergency_contacts`, and `patient_baseline_profiles` explicitly excludes `app.actor_scope = 'PLATFORM_ADMIN'` from automatic read/write access.
4. **Verified Guardian Authority Only:** Access to a `GUARDIAN_MANAGED_MINOR` requires a `guardian_relationships` row with `verification_status = 'VERIFIED'`, `revoked_at IS NULL`, and `(expires_at IS NULL OR expires_at > now())`. Pending, revoked, or expired guardians see zero rows.
5. **Explicit, Purpose-Scoped, Revocable Consent:** Non-owner, non-guardian access requires an `ACTIVE`, non-revoked, non-expired `patient_consent_grants` row matching the requested purpose (`PROFILE_VIEW`, `EMERGENCY_PROFILE_VIEW`, `CARE_COORDINATION`, `CLINICAL_CONSULTATION`, `FAMILY_WELLNESS_SUMMARY`). Revoking consent removes PostgreSQL RLS visibility immediately.
6. **Immutable Access Audit Trail:** `patient_access_audit_events` is protected by `patient_access_audit_events_immutable` (`BEFORE UPDATE OR DELETE`, `ERRCODE 42501`).
7. **Subscriptions Never Buy Medical Access:** `evaluatePatientAccessDecision` explicitly denies cross-patient access backed solely by a paid subscription (`DENY_SUBSCRIPTION_NEVER_GRANTS_MEDICAL_ACCESS`).


## Application-to-Database Authorization Trust Boundary (STEP 07B)
- Every patient profile and emergency contact operation enforces **dual-layer authorization**:
  1. Server-side ReBAC (`authorizePatientSubjectAccess` + `evaluatePatientAccessDecision`) evaluating live PostgreSQL ownership, guardian verification, caregiver status, and explicit consent grants.
  2. PostgreSQL `FORCE ROW LEVEL SECURITY` (`withUserAccountTransaction` with `actorScope: 'PATIENT'`) preventing cross-patient reads/writes even if application code were misconfigured.
- Denied access attempts are written to `patient_access_audit_events` in an independent out-of-band transaction (`recordDeniedPatientAccessAudit`) so denials survive outer transaction rollbacks.
- Raw family invitation tokens are hashed with SHA-256 (`token_hash`) before storage and are never returned by service APIs, logged, or persisted in audit metadata.


## STEP 07C Guardian Disputes & Adulthood Boundary Enforcement
- Disputed guardian relationships (`is_disputed = true`) and subjects who have reached 18 years of age (`age(CURRENT_DATE, date_of_birth) >= INTERVAL '18 years'`) fail closed automatically in both ReBAC (`DENY_GUARDIAN_DISPUTED`, `DENY_MINOR_GUARDIAN_EXPIRED_AT_ADULTHOOD`) and PostgreSQL `FORCE RLS` even without any background scheduler.
- Historical patient records are never deleted on guardianship revocation or adulthood transition, and no authentication account is ever auto-linked.


## STEP 07D Caregiver Consent, Field-Level Projection & Concurrent Revocation Behavior
- **Field-Level Consent Filtering:** Because `patient_baseline_profiles` stores multiple sensitive categories (`BLOOD_GROUP`, `ALLERGIES`, `MEDICATIONS`, `CONDITIONS`, `EMERGENCY_NOTES`), MediSphere enforces `allowedCategories` projection in `getPatientBaselineHealth` at the application layer in addition to PostgreSQL `FORCE RLS` — never relying on row-level security alone.
- **Concurrent Revocation Semantics:** `revokePatientConsent` and `revokeCaregiverRelationship` acquire row-level `FOR UPDATE` locks before setting `status = 'REVOKED'` and `revoked_at = now()`. Any subsequent transaction immediately sees the revoked state under both application ReBAC and PostgreSQL `FORCE RLS`; an in-flight `READ COMMITTED` read transaction that started strictly before commit finishes its snapshot consistently, while all subsequent requests are denied immediately.
- **Provenance Guarantee:** Baseline health summaries are always labeled `PATIENT_REPORTED_UNVERIFIED` (`clinicianVerified: false`) and enforced by PostgreSQL CHECK constraint `patient_baseline_provenance_never_clinician`.
- **UI Explicit Opt-In Consent & Compliance Disclosure (STEP 07E-3):** The `/patient/consents` UI never preselects sensitive health categories and mandates a 5-point review modal (recipient, categories, purpose, duration, revocation method) before submission. The `/admin/guardians` portal enforces dedicated `GUARDIAN_VERIFICATION_QUEUE_READ` / `GUARDIAN_VERIFICATION_REVIEW` permissions with MFA + recent authentication and explicitly labels verification as synthetic (not external civil registry verification).

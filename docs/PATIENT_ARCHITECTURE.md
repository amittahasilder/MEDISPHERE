# MediSphere — Patient & Family Architecture (STEP 07A)

## 1. Independent Patient Subject Identity
- Canonical patient identity is modeled by `patients.id` (`PatientProfile`), strictly decoupled from authentication credentials (`users.id`).
- `patients.user_id` is nullable and unique:
  - `SELF_MANAGED_ADULT`: linked to an authenticated adult/senior `users.id` (`age_zone IN ('ADULT', 'SENIOR')`).
  - `GUARDIAN_MANAGED_MINOR`: `user_id` **MUST** be `NULL` (enforced by PostgreSQL CHECK constraint `patients_minor_no_auth_credentials`) and `age_zone = 'KIDS'`. Minors under 18 cannot hold independent login credentials.
  - `DEPENDENT_SENIOR`: `age_zone = 'SENIOR'`, supporting optional delegated caregiver coordination.

## 2. Age-Zone Experience Foundation
Kids (`< 18`), Adult (`18–59`), and Senior (`>= 60`) zones are patient experiences layered on top of MediSphere's single global human identity — never separate authentication systems.
- Implemented in `src/modules/patients/domain/age-zones.ts` (`calculateAgeInYearsUtc`, `deriveAgeZoneFromDob`, `assertEligibleForSelfRegistration`, `assertValidPatientSubjectIdentity`, `AGE_ZONE_EXPERIENCE_CONFIG`).

## 3. Modular Tables (`prisma/schema/30_patients_family.prisma`)
1. `patients` — canonical patient subject identity & demographics
2. `patient_emergency_contacts` — emergency contacts owned by patient subject
3. `patient_baseline_profiles` — non-diagnostic patient-declared safety summary (allergies, chronic conditions, medications, emergency notes)
4. `family_groups` — household/family wellness groups
5. `family_members` — group membership (grants **zero** automatic medical access)
6. `family_invitations` — hashed-token, expiring family invitations
7. `guardian_relationships` — minor-to-guardian authority (`PENDING_REVIEW`, `VERIFIED`, `REVOKED`, `EXPIRED`)
8. `caregiver_relationships` — delegated caregiver coordination (`PENDING_CONSENT`, `ACTIVE`, `REVOKED`, `EXPIRED`)
9. `patient_consent_grants` — explicit deny-by-default ReBAC grants by purpose & expiry
10. `patient_access_audit_events` — append-only immutable audit trail (`ERRCODE 42501` on `UPDATE`/`DELETE`)

## 4. Safety & Commercial Separation
- Commercial subscriptions (`PATIENT_FREE`, `PATIENT_PLUS`, `PATIENT_PREMIUM_FAMILY`, `DOCTOR_*`, `ENTERPRISE_*`) never grant cross-patient or clinical record access.
- Clinical diagnosis, prescribing, and live medical services remain disabled (`CLINICAL_AI_ENABLED=false`, `LIVE_MEDICAL_SERVICES_ENABLED=false`).


## 5. STEP 07B Application Services & Trust Boundary
- **Patient Profile Service (`src/modules/patients/patient-profile-service.ts`):** `createAdultPatientProfile`, `getMyPatientProfile`, `getPatientProfileById`, `updatePatientProfile` (strict allowlist excluding ownership/DOB/roles), `correctPatientSensitiveIdentity` (requires recent authentication + audit reason), and `computePatientProfileCompletion`.
- **Emergency Contact Service (`src/modules/patients/emergency-contact-service.ts`):** `addEmergencyContact`, `listEmergencyContacts`, `updateEmergencyContact`, `setPrimaryEmergencyContact`, `removeEmergencyContact` (subscription-independent safety floor, atomic primary contact uniqueness).
- **Family Group & Invitation Services (`family-service.ts`, `family-invitation-service.ts`):** `createFamilyGroup`, `getAuthorizedFamilyGroup`, `listMyFamilyMemberships`, `updateFamilyGroupDetails`, `leaveFamilyGroup` (blocks final organizer exit), `removeFamilyMember`, `transferFamilyOrganizer`, `archiveFamilyGroup` (preserves patient profiles/history), plus `createFamilyInvitation`, `listAuthorizedFamilyInvitations`, `acceptFamilyInvitation` (row-locked single-use, verified-email-bound), `rejectFamilyInvitation`, `revokeFamilyInvitation`, `resendFamilyInvitation`, `expireStaleFamilyInvitations`.
- **Commercial Capacity (`PATIENT_FAMILY_WORKSPACE`):** Enforced via `resolveEffectiveEntitlementsInTx` (`PATIENT_PREMIUM_FAMILY` = 6 seats; `PATIENT_FREE`/`PATIENT_PLUS` fail closed for multi-member invitations with `maxMembers = 1` while preserving existing profiles/members on downgrade/expiration).


## 6. STEP 07C Guardian-Managed Minor & Adulthood Transition Services
- Implemented `src/modules/patients/guardian-service.ts` (`createGuardianManagedMinor`, `requestAdditionalGuardianAuthority`, `listAuthorizedDependents`, `getMinorProfileForGuardian`, `updateMinorProfileForGuardian`, `listGuardianVerificationQueue`, `reviewGuardianApplication`, `suspendOrRevokeGuardianAuthority`, `flagGuardianDispute`, `listGuardianVerificationHistory`, `evaluateAdulthoodTransitionEligibility`). See `docs/GUARDIAN_VERIFICATION.md` for full workflow & legal disclaimers.


## 7. STEP 07D Caregiver Delegation, Explicit Consent & Baseline Health Services
- **Caregiver Service (`src/modules/patients/caregiver-service.ts`):** `inviteCaregiver`, `acceptCaregiverInvitation` (single-use verified-email-bound, row-locked), `rejectCaregiverInvitation`, `suspendCaregiverRelationship`, `revokeCaregiverRelationship` (auto-revoking linked caregiver consents), and `listCaregiverRelationshipHistory`. Accepting a caregiver invitation activates the relationship ONLY (`hasAutomaticMedicalAccess: false`).
- **Explicit Consent Service (`src/modules/patients/consent-service.ts`):** `grantPatientConsent` (purpose-scoped + field-level `allowedCategories`, requires `ACTIVE` caregiver relationship for `CAREGIVER_USER`, blocks self-grants and onward delegation), `revokePatientConsent` (row-locked immediate revocation, subscription-independent), and `listPatientConsents`.
- **Baseline Health Summary Service (`src/modules/patients/baseline-health-service.ts`):** `upsertPatientBaselineHealth`, `getPatientBaselineHealth`, and `listBaselineHealthHistory` distinguishing `UNKNOWN`, `NONE_REPORTED`, and `PATIENT_REPORTED` (`provenanceLabel = "PATIENT_REPORTED_UNVERIFIED"`, `clinicianVerified: false`), enforcing field-level category redaction at the application layer in addition to PostgreSQL `FORCE RLS`.

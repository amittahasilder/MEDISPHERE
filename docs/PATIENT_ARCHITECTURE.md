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

## 6. STEP 07E-1 REST API Contracts & Security Boundaries

All 45 patient, family, guardian, caregiver, consent, and baseline health Route Handlers enforce:
- Server-derived authenticated actor via `requireVerifiedActiveActor(request.headers)`.
- CSRF/origin validation (`assertTrustedMutationOrigin`) on all state-changing requests.
- `Cache-Control: private, no-store, max-age=0`, `Pragma: no-cache`, and `Vary: Cookie, Authorization` on all success and error responses.
- Persistent PostgreSQL sliding-window rate limiting (`enforcePatientApiRateLimit` backed by `auth_rate_limit_buckets`).
- Optional persistent idempotency (`Idempotency-Key` header backed by `idempotency_keys`) on retryable creation endpoints with `409 Conflict` on payload mismatch.
- Bounded pagination (`limit` default 20, max 50; `offset` 0..10000) on list endpoints.
- Strict Zod `.strict()` schemas rejecting client-supplied ownership or authorization fields.

### Endpoint Summary
1. **Patient Profiles:** `GET/POST/PATCH /api/patients/me`, `POST /api/patients/me/identity-correction` (recent auth), `GET /api/patients/me/completion`, `GET /api/patients/me/dependents`, `GET /api/patients/me/age-zone`, `GET/PATCH /api/patients/[patientId]`.
2. **Emergency Contacts:** `GET/POST /api/patients/[patientId]/emergency-contacts` (max 5, atomic primary), `PATCH/DELETE /api/patients/[patientId]/emergency-contacts/[contactId]`, `POST /api/patients/[patientId]/emergency-contacts/[contactId]/primary`.
3. **Family Management:** `GET/POST /api/families`, `GET/PATCH /api/families/[familyId]`, `GET /api/families/[familyId]/members` (minimal non-medical projection), `DELETE /api/families/[familyId]/members/[memberId]`, `POST /api/families/[familyId]/leave`, `POST /api/families/[familyId]/transfer-organizer`, `POST /api/families/[familyId]/archive`, `GET/POST /api/families/[familyId]/invitations`, `POST /api/families/invitations/accept`, `POST /api/families/invitations/reject`, `POST /api/families/[familyId]/invitations/[invitationId]/revoke`, `POST /api/families/[familyId]/invitations/[invitationId]/resend`.
4. **Child, Guardian & Restricted Compliance Admin:** `GET/POST /api/patients/minors`, `GET/PATCH /api/patients/minors/[patientId]` (includes adulthood transition eligibility), `GET/POST /api/guardians/relationships`, `GET /api/guardians/relationships/[relationshipId]`, `POST /api/guardians/relationships/[relationshipId]/dispute`, `GET /api/guardians/relationships/[relationshipId]/history`, `GET /api/admin/guardians` (`platform:guardians:queue:read` + MFA), `POST /api/admin/guardians/[relationshipId]/review` (`platform:guardians:review` + MFA + recent auth), `POST /api/admin/guardians/[relationshipId]/status` (`platform:guardians:review` + MFA + recent auth).
5. **Caregiver Delegation:** `GET /api/patients/[patientId]/caregivers`, `POST /api/patients/[patientId]/caregivers/invitations`, `POST /api/patients/[patientId]/caregivers/invitations/[invitationId]/revoke`, `POST /api/caregivers/invitations/accept`, `POST /api/caregivers/invitations/reject`, `POST /api/patients/[patientId]/caregivers/[relationshipId]/suspend`, `POST /api/patients/[patientId]/caregivers/[relationshipId]/revoke`, `GET /api/patients/[patientId]/caregivers/[relationshipId]/history`.
6. **Consent & Privacy:** `GET/POST /api/patients/[patientId]/consents` (`?status=ACTIVE|HISTORICAL|ALL`), `GET /api/patients/[patientId]/consents/[consentId]`, `POST /api/patients/[patientId]/consents/[consentId]/revoke` (subscription-independent), `POST /api/patients/[patientId]/consents/revoke-recipient` (subscription-independent), `GET /api/patients/[patientId]/access-history`.
7. **Baseline Health Summaries:** `GET/PUT /api/patients/[patientId]/baseline-health` (validates `?purpose=` against `BASELINE_READ_ALLOWED_PURPOSES` + active consent; field-level category redaction before serialization; `clinicianVerified: false`), `GET /api/patients/[patientId]/baseline-health/history`.

## 7. STEP 07E-2 Patient Frontend Routes & Privacy Controls

- **Authenticated Routes:** `/patient/dashboard`, `/patient/profile`, `/patient/health-summary`, `/patient/emergency-contacts`, `/kids`, `/adult`, `/senior` — each protected by both `src/proxy.ts` (`Cache-Control: private, no-store, max-age=0`) and Server Component `requireVerifiedPageActor()`.
- **Client Privacy Guarantees:** All fetches use `cache: "no-store"` and `AbortController` cancellation on subject/dependent switches (clearing previous subject state immediately so prior patient data never flashes); medical data is never written to `localStorage` or `sessionStorage`.
- **Deferred to STEP 07E-3:** Full Family Workspace UI, Compliance Guardian Verification Queue UI, Caregiver Invitation/Delegation UI, and Explicit Consent Administration UI.

## 8. STEP 07E-3 Family, Guardian, Caregiver & Privacy Portals

- **Completed Routes (8):** `/patient/family`, `/patient/family/invitations`, `/patient/dependents`, `/patient/guardians`, `/patient/caregivers`, `/patient/consents`, `/patient/access-history`, and `/admin/guardians`.
- **Read-Only Invitation Listing Endpoints Added:** `GET /api/families/invitations`, `GET /api/caregivers/invitations`, and `GET /api/patients/[patientId]/caregivers/invitations` — strictly returning non-sensitive invitation metadata (`id`, `invitedEmail`, `status`, `expiresAt`) and never exposing `tokenHash` or raw tokens.
- **Consent & Governance UI Invariants:** Explicit opt-in consent categories (zero preselected), mandatory 5-disclosure review modal before granting, immediate UI invalidation after revocation, dependent-switch `AbortController` cancellation, and server-side `GUARDIAN_VERIFICATION_QUEUE_READ` / `GUARDIAN_VERIFICATION_REVIEW` + MFA gating on `/admin/guardians`.

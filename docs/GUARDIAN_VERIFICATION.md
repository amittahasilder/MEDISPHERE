# MediSphere — Guardian Verification & Adulthood Transition Architecture (STEP 07C)

## 1. Guardian-Managed Minor Subject Rules
- Every minor patient (`subjectType = GUARDIAN_MANAGED_MINOR`) has `userId = NULL` and `ageZone = KIDS`, enforced at both the application layer (`assertValidPatientSubjectIdentity`) and PostgreSQL (`patients_minor_no_auth_credentials`).
- Creating a minor (`createGuardianManagedMinor`) creates an initial `GuardianRelationship` in `PENDING_REVIEW` status and returns only minimal onboarding metadata (`hasPrivateAccessYet: false`).

## 2. Compliance Verification Lifecycle
Supported `GuardianVerificationStatus` states:
- `PENDING_REVIEW` → `ADDITIONAL_INFO_REQUIRED` / `VERIFIED` / `REJECTED`
- `VERIFIED` → `SUSPENDED` / `REVOKED` / `EXPIRED`
- **Authorization Requirements:** `reviewGuardianApplication`, `suspendOrRevokeGuardianAuthority` (non-self), and `flagGuardianDispute` require compliance role (`ORG_ONBOARDING_REVIEW`), MFA, and recent authentication. Self-approval is strictly blocked (`guardianUserId === actor.userId` or `grantedByUserId === actor.userId`).
- **Compliance Isolation:** Compliance reviewers see only minimal verification queue metadata (`listGuardianVerificationQueue`); PostgreSQL `FORCE RLS` excludes `PLATFORM_ADMIN` from private patient/baseline records.
- **Append-Only History:** Every state transition writes an immutable record to `guardian_verification_events` (`ERRCODE 42501` on `UPDATE`/`DELETE`).

## 3. Multiple Guardians & Dispute Fail-Closed
- Each co-guardian applies independently (`requestAdditionalGuardianAuthority`) with individual `authorityScope`, `canManageProfile`, `canManageConsent`, and optional `expiresAt`.
- Existing guardians cannot verify other guardians.
- Flagging a dispute (`isDisputed = true`) fails closed immediately in both `evaluatePatientAccessDecision` (`DENY_GUARDIAN_DISPUTED`) and PostgreSQL `FORCE RLS` (`gr.is_disputed = false`).

## 4. Calendar-Aware Adulthood Transition Foundation
- Product-level age threshold (`ADULT_AGE_THRESHOLD_YEARS = 18`) is enforced immediately at the birthday boundary in **both** `evaluatePatientAccessDecision` (`DENY_MINOR_GUARDIAN_EXPIRED_AT_ADULTHOOD`) and PostgreSQL `FORCE RLS` (`age(CURRENT_DATE, date_of_birth) < INTERVAL '18 years'`) even without a background scheduler.
- `evaluateAdulthoodTransitionEligibility` marks `adulthoodTransitionStatus = ELIGIBLE_PENDING_REVIEW` without deleting historical records or auto-linking any authentication account.

## 5. Unresolved Jurisdiction-Specific Legal Disclaimer
- MediSphere currently uses synthetic verification evidence notes only and does **not** claim official government registry, birth-registration, or court guardianship verification. Formal legal/jurisdictional verification standards (e.g., Bangladesh Guardians and Wards Act / civil registry checks) remain required before live launch.

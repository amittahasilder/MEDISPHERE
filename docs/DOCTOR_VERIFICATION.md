# MediSphere Doctor Credential Verification Workflow (BMDC Foundation)

## 1. Purpose & Regulatory Boundary

MediSphere prepares a compliance-reviewed professional verification foundation tailored for Bangladesh's **BMDC** (Bangladesh Medical & Dental Council) registration model while remaining strictly safe and honest:
- **No Claimed Live BMDC API:** MediSphere does **not** claim automated integration with any official BMDC registry in STEP 05; development and test suites use **synthetic** credential records only.
- **No Auto-Approval:** Submitted applications strictly enter `PENDING_REVIEW` (`UNVERIFIED` -> `PENDING_REVIEW`).
- **Complete Subscription Decoupling:** Holding any commercial plan (`FREE`, `PRO`, `ELITE`) NEVER grants or alters verification status.
- **Clinical Safety Release Gate Preserved:** Even when a clinician achieves `VERIFIED` status, clinical endpoints (`/api/clinical/privilege-check`) remain blocked (`503 FEATURE_DISABLED`) while `LIVE_MEDICAL_SERVICES_ENABLED=false`.

## 2. Verification Lifecycle States

`UNVERIFIED` · `PENDING_REVIEW` · `VERIFIED` · `REJECTED` · `SUSPENDED` · `REVOKED`

## 3. Submission & Compliance Review Flow

1. **Clinician Submission (`GET/POST /api/doctor/application`):** Submits BMDC registration number, registration authority (`BMDC`), primary specialty, medical qualifications, practice address, and synthetic credential metadata. Writes `doctor_verification_events` + immutable `DOCTOR_APPLICATION_SUBMITTED` audit log.
2. **Compliance Queue (`/admin/doctors` · `GET /api/admin/doctors`):** Accessible strictly to MFA-verified `COMPLIANCE_ADMIN` / `SUPER_ADMIN`.
3. **Compliance Review (`POST /api/admin/doctors/[applicationId]/review`):**
   - Enforces MFA + recent authentication.
   - Blocks **self-approval** (`application.userId === actor.userId` -> `403`).
   - Supports `REQUEST_INFO`, `APPROVE` (`VERIFIED`), `REJECT`, `SUSPEND`, and `REVOKE`.
   - Every transition atomically writes an append-only `doctor_verification_events` record (protected by PostgreSQL immutability trigger) and an immutable `audit_events` + `security_events` record.

Doctor public marketplace discovery, scheduling profiles, and patient consultations will be implemented in later phases (STEP 08+).

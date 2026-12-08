# MediSphere Organization Onboarding & Lifecycle Workflow

## 1. Application Submission (`/organization/onboarding` · `POST /api/organization/onboarding`)

Authenticated email-verified users submit an onboarding request capturing:
- Organization display name & legal business name
- Organization type (`CLINIC`, `HOSPITAL`, `DIAGNOSTIC_CENTER`, `MEDICAL_PRACTICE`, `HEALTHCARE_ORGANIZATION`, `CORPORATE_HEALTH`, or reserved `PHARMACY`)
- Registration number & licensing authority (e.g., DGHS)
- Business address, contact email, contact phone
- Authorized representative name & title

All applications enter `PENDING_VERIFICATION` and are **never** automatically approved. Note: MediSphere does not claim live external government business registry API verification; compliance decisions represent manual review workflows with immutable history.

## 2. Compliance Review & Atomic Provisioning (`POST /api/admin/organizations/[id]/review`)

Requires `COMPLIANCE_ADMIN` or `SUPER_ADMIN` with active session MFA (`mfaVerifiedAt`) and recent authentication (`<= 10m`). Self-approval (`applicantUserId === reviewerUserId`) is strictly prohibited (`403`).

Supported compliance actions:
- `REQUEST_INFO`: transitions application to `INFO_REQUESTED` with reviewer notes so the applicant can update details.
- `REJECT`: transitions application to `REJECTED` requiring an explicit rejection reason.
- `APPROVE`: executes atomically in `Serializable` isolation with a conditional `updateMany` claim (preventing race conditions & duplicate approvals, returning `409` on concurrent losers):
  1. Validates active, email-verified applicant status.
  2. Creates `tenant_workspaces` (`ACTIVE`).
  3. Creates 1:1 `organizations` (`ACTIVE`).
  4. Creates initial primary `organization_branches` (`MAIN`, `isPrimary = true`).
  5. Assigns initial `ORG_OWNER` in `organization_members` + `organization_member_roles`.
  6. Links `approved_organization_id`, records append-only `organization_verification_events`, and writes immutable `audit_events` + `security_events`.

## 3. Suspension & Reactivation (`POST /api/admin/organizations/[id]/status`)

Suspending an organization sets both `organizations.status = 'SUSPENDED'` and `tenant_workspaces.status = 'SUSPENDED'`, clears active session selections pointing to the organization, records `organization_verification_events`, and immediately blocks all member API/UI access.

## 4. Document Storage Boundary

No insecure public document storage is introduced in STEP 05. Future KYC/license file uploads must use private authenticated object storage with compliance-scoped authorization.

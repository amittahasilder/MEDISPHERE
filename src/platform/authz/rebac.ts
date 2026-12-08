import type {
  AnyOrganizationRole,
  BranchId,
  ClinicalRecordId,
  FamilyGroupId,
  OrganizationId,
  PatientProfileId,
  PlatformRole,
  UserId,
} from "@/types/common";
import type { ClinicalPermission } from "./permissions";

/**
 * MediSphere Relationship-Based Access Control (ReBAC) & Consent Policy
 * Foundation (STEP 05 — TASK 10).
 *
 * Architectural Boundary:
 * - Prepares typed relationship & explicit consent contracts for STEP 07
 *   (Patients & Family) and STEP 10 (Clinical Records & Consent Sharing).
 * - ALL unimplemented relationship-based clinical permissions default to DENIED.
 * - NEVER fabricates patient consent.
 * - NEVER grants unrestricted clinical access through:
 *   - Family group membership alone
 *   - Doctor verification alone (without an active care relationship + explicit consent)
 *   - Organization membership alone
 *   - Platform SUPER_ADMIN / PLATFORM_ADMIN roles alone
 *   - Commercial subscription tiers
 */

export interface PatientOwnershipRelation {
  readonly kind: "PATIENT_SELF_OWNERSHIP";
  readonly userId: UserId | string;
  readonly patientProfileId: PatientProfileId | string;
}

export interface GuardianRelation {
  readonly kind: "LEGAL_GUARDIAN";
  readonly guardianUserId: UserId | string;
  readonly dependentPatientProfileId: PatientProfileId | string;
  readonly familyGroupId: FamilyGroupId | string;
  readonly verifiedLegalAuthority: boolean;
  readonly revokedAt: Date | null;
}

export interface AuthorizedCaregiverRelation {
  readonly kind: "AUTHORIZED_CAREGIVER";
  readonly caregiverUserId: UserId | string;
  readonly patientProfileId: PatientProfileId | string;
  readonly grantedByPatientUserId: UserId | string;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface DoctorPatientCareRelation {
  readonly kind: "DOCTOR_PATIENT_CARE";
  readonly doctorUserId: UserId | string;
  readonly patientProfileId: PatientProfileId | string;
  readonly organizationId: OrganizationId | string | null;
  readonly activeCareEpisode: boolean;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
}

export interface OrganizationBranchMembershipRelation {
  readonly kind: "ORGANIZATION_BRANCH_MEMBERSHIP";
  readonly userId: UserId | string;
  readonly organizationId: OrganizationId | string;
  readonly branchId: BranchId | string | null;
  readonly role: AnyOrganizationRole;
  readonly membershipActive: boolean;
  readonly organizationActive: boolean;
}

export interface ExplicitConsentGrant {
  readonly consentId: string;
  readonly patientProfileId: PatientProfileId | string;
  readonly granteeUserId: UserId | string;
  readonly scope: readonly ClinicalPermission[];
  readonly recordIds: readonly (ClinicalRecordId | string)[] | "ALL_AUTHORIZED";
  readonly grantedAt: Date;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface ClinicalRelationshipContext {
  readonly actorUserId: UserId | string;
  readonly actorAccountActive: boolean;
  readonly actorEmailVerified: boolean;
  readonly actorMfaVerified: boolean;
  readonly actorPlatformRoles: readonly PlatformRole[];
  readonly actorIsVerifiedDoctor: boolean;
  readonly liveMedicalServicesEnabled: boolean;
  readonly clinicalSharingModuleImplemented: boolean;
  readonly targetPatientProfileId: PatientProfileId | string;
  readonly targetRecordId?: ClinicalRecordId | string;
  readonly requestedPermission: ClinicalPermission;
  readonly ownership?: PatientOwnershipRelation | null;
  readonly guardianRelation?: GuardianRelation | null;
  readonly caregiverRelation?: AuthorizedCaregiverRelation | null;
  readonly careRelation?: DoctorPatientCareRelation | null;
  readonly orgMembership?: OrganizationBranchMembershipRelation | null;
  readonly explicitConsents?: readonly ExplicitConsentGrant[];
  readonly now?: Date;
}

export interface ClinicalAccessEvaluation {
  readonly allowed: boolean;
  readonly reasonCode:
    | "DENIED_ACCOUNT_INACTIVE"
    | "DENIED_EMAIL_UNVERIFIED"
    | "DENIED_LIVE_MEDICAL_SERVICES_DISABLED"
    | "DENIED_CLINICAL_SHARING_NOT_IMPLEMENTED"
    | "DENIED_ADMIN_NO_CLINICAL_ACCESS"
    | "DENIED_ORG_ROLE_NO_CLINICAL_ACCESS"
    | "DENIED_DOCTOR_UNVERIFIED"
    | "DENIED_NO_ACTIVE_CARE_OR_CONSENT"
    | "DENIED_CONSENT_EXPIRED_OR_REVOKED"
    | "DENIED_DEFAULT";
  readonly message: string;
}

/**
 * Checks whether an explicit patient consent grant is currently valid
 * (neither revoked nor expired) and covers the requested clinical permission.
 */
export function isConsentGrantActive(
  grant: ExplicitConsentGrant,
  actorUserId: string,
  patientProfileId: string,
  permission: ClinicalPermission,
  now: Date = new Date(),
  targetRecordId?: string,
): boolean {
  if (grant.granteeUserId !== actorUserId) return false;
  if (grant.patientProfileId !== patientProfileId) return false;
  if (grant.revokedAt !== null) return false;
  if (grant.expiresAt !== null && grant.expiresAt.getTime() <= now.getTime()) {
    return false;
  }
  if (!grant.scope.includes(permission)) return false;
  if (
    grant.recordIds !== "ALL_AUTHORIZED" &&
    targetRecordId !== undefined &&
    !grant.recordIds.includes(targetRecordId)
  ) {
    return false;
  }
  return true;
}

/**
 * Deny-by-default ReBAC clinical access evaluator (STEP 05 policy foundation).
 *
 * Even when all future relationship objects are provided, STEP 05 keeps live
 * clinical record sharing strictly denied until STEP 07/10 clinical workflows
 * and `LIVE_MEDICAL_SERVICES_ENABLED` safety sign-off are completed.
 */
export function evaluateClinicalRelationshipAccess(
  ctx: ClinicalRelationshipContext,
): ClinicalAccessEvaluation {
  const now = ctx.now ?? new Date();

  if (!ctx.actorAccountActive) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_ACCOUNT_INACTIVE",
      message: "Account must be active before evaluating clinical relationships.",
    });
  }

  if (!ctx.actorEmailVerified) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_EMAIL_UNVERIFIED",
      message: "Verified email is required before evaluating clinical relationships.",
    });
  }

  if (!ctx.liveMedicalServicesEnabled) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_LIVE_MEDICAL_SERVICES_DISABLED",
      message:
        "Live clinical medical services are disabled by platform safety gate.",
    });
  }

  if (!ctx.clinicalSharingModuleImplemented) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_CLINICAL_SHARING_NOT_IMPLEMENTED",
      message:
        "Clinical record sharing and consent workflows are not enabled in this release; default decision is DENIED.",
    });
  }

  // Platform roles NEVER grant clinical record access
  if (
    ctx.actorPlatformRoles.length > 0 &&
    !ctx.ownership &&
    !ctx.careRelation &&
    !ctx.guardianRelation &&
    !ctx.caregiverRelation
  ) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_ADMIN_NO_CLINICAL_ACCESS",
      message:
        "Platform administration roles do not confer access to private clinical records.",
    });
  }

  // Organization membership alone NEVER grants clinical record access
  if (
    ctx.orgMembership &&
    !ctx.ownership &&
    !ctx.careRelation &&
    !ctx.guardianRelation &&
    !ctx.caregiverRelation
  ) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_ORG_ROLE_NO_CLINICAL_ACCESS",
      message:
        "Organization membership roles do not independently grant clinical record access.",
    });
  }

  // Clinical diagnosis / prescribing strictly requires verified doctor + MFA
  if (
    (ctx.requestedPermission === "clinical:diagnosis:write" ||
      ctx.requestedPermission === "clinical:prescription:write") &&
    (!ctx.actorIsVerifiedDoctor || !ctx.actorMfaVerified)
  ) {
    return Object.freeze({
      allowed: false,
      reasonCode: "DENIED_DOCTOR_UNVERIFIED",
      message:
        "Verified doctor credentials and MFA verification are required for clinical write actions.",
    });
  }

  // Verify explicit non-expired, non-revoked consent if consents were provided
  const consents = ctx.explicitConsents ?? [];
  if (consents.length > 0) {
    const hasActiveConsent = consents.some((grant) =>
      isConsentGrantActive(
        grant,
        String(ctx.actorUserId),
        String(ctx.targetPatientProfileId),
        ctx.requestedPermission,
        now,
        ctx.targetRecordId ? String(ctx.targetRecordId) : undefined,
      ),
    );
    if (!hasActiveConsent) {
      return Object.freeze({
        allowed: false,
        reasonCode: "DENIED_CONSENT_EXPIRED_OR_REVOKED",
        message:
          "Patient consent grant is expired, revoked, or does not cover the requested scope.",
      });
    }
  }

  // Fail closed in STEP 05 foundation even if caller toggles flags in tests without full STEP 10 policy engine
  return Object.freeze({
    allowed: false,
    reasonCode: "DENIED_NO_ACTIVE_CARE_OR_CONSENT",
    message:
      "Relationship-based clinical access defaults to DENIED until STEP 07/10 clinical consent enforcement is implemented.",
  });
}

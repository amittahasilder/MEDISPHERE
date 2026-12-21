import {
  ADULT_AGE_THRESHOLD_YEARS,
  calculateAgeInYearsUtc,
  type PatientSubjectType,
} from "./age-zones";

export type PatientAccessAction =
  | "PATIENT_PROFILE_READ"
  | "PATIENT_PROFILE_WRITE"
  | "PATIENT_EMERGENCY_READ"
  | "PATIENT_BASELINE_READ"
  | "PATIENT_BASELINE_WRITE"
  | "PATIENT_CONSENT_MANAGE"
  | "PATIENT_CLINICAL_RECORD_ACCESS";

export type ConsentPurposeCode =
  | "PROFILE_VIEW"
  | "EMERGENCY_PROFILE_VIEW"
  | "CARE_COORDINATION"
  | "CLINICAL_CONSULTATION"
  | "FAMILY_WELLNESS_SUMMARY";

export interface PatientAccessSubjectSnapshot {
  readonly patientId: string;
  readonly userId: string | null;
  readonly subjectType: PatientSubjectType;
  readonly dateOfBirth?: Date | null;
  readonly status: "ACTIVE" | "SUSPENDED" | "DECEASED" | "ARCHIVED";
}

export interface PatientAccessActorSnapshot {
  readonly userId: string;
  readonly accountStatus: "ACTIVE" | "SUSPENDED" | "DEACTIVATED";
  readonly emailVerified: boolean;
  readonly platformRoles: readonly string[];
  readonly isVerifiedBmdcDoctor: boolean;
  readonly hasActivePaidSubscription: boolean;
}

export interface GuardianRelationshipSnapshot {
  readonly minorPatientId: string;
  readonly guardianUserId: string;
  readonly verificationStatus:
    | "PENDING_REVIEW"
    | "ADDITIONAL_INFO_REQUIRED"
    | "VERIFIED"
    | "REJECTED"
    | "SUSPENDED"
    | "REVOKED"
    | "EXPIRED";
  readonly isDisputed?: boolean;
  readonly canManageProfile: boolean;
  readonly canManageConsent: boolean;
  readonly revokedAt: Date | null;
  readonly expiresAt: Date | null;
}

export type BaselineHealthCategory =
  | "BLOOD_GROUP"
  | "ALLERGIES"
  | "MEDICATIONS"
  | "CONDITIONS"
  | "EMERGENCY_NOTES";

export const ALL_BASELINE_HEALTH_CATEGORIES: readonly BaselineHealthCategory[] =
  Object.freeze([
    "BLOOD_GROUP",
    "ALLERGIES",
    "MEDICATIONS",
    "CONDITIONS",
    "EMERGENCY_NOTES",
  ] as const);

export interface CaregiverRelationshipSnapshot {
  readonly patientId: string;
  readonly caregiverUserId: string;
  readonly status:
    | "PENDING_CONSENT"
    | "ACTIVE"
    | "SUSPENDED"
    | "REVOKED"
    | "EXPIRED";
  readonly scope:
    | "APPOINTMENTS_ONLY"
    | "EMERGENCY_CONTACT"
    | "CARE_COORDINATION"
    | "FULL_DELEGATED_VIEW";
  readonly suspendedAt?: Date | null;
  readonly revokedAt: Date | null;
  readonly expiresAt: Date | null;
}

export interface PatientConsentGrantSnapshot {
  readonly patientId: string;
  readonly granteeType?: "USER" | "DOCTOR_USER" | "ORGANIZATION" | "CAREGIVER_USER";
  readonly granteeUserId: string | null;
  readonly purpose: ConsentPurposeCode;
  readonly allowedCategories?: readonly string[];
  readonly status: "ACTIVE" | "REVOKED" | "EXPIRED";
  readonly revokedAt: Date | null;
  readonly expiresAt: Date | null;
}

export interface EvaluatePatientAccessInput {
  readonly action: PatientAccessAction;
  readonly subject: PatientAccessSubjectSnapshot;
  readonly actor: PatientAccessActorSnapshot;
  readonly isSameFamilyMember: boolean;
  readonly guardianRelationship: GuardianRelationshipSnapshot | null;
  readonly caregiverRelationship: CaregiverRelationshipSnapshot | null;
  readonly consentGrants: readonly PatientConsentGrantSnapshot[];
  readonly liveMedicalServicesEnabled: boolean;
  readonly now?: Date;
}

export interface PatientAccessDecision {
  readonly allowed: boolean;
  readonly reasonCode:
    | "ALLOW_SELF_OWNER"
    | "ALLOW_VERIFIED_GUARDIAN"
    | "ALLOW_EXPLICIT_CONSENT"
    | "ALLOW_VERIFIED_CLINICAL_CONSENT"
    | "DENY_INACTIVE_OR_UNVERIFIED_ACTOR"
    | "DENY_CLINICAL_SERVICES_DISABLED"
    | "DENY_UNVERIFIED_DOCTOR_CLINICAL"
    | "DENY_GUARDIAN_NOT_VERIFIED_OR_INACTIVE"
    | "DENY_GUARDIAN_DISPUTED"
    | "DENY_MINOR_GUARDIAN_EXPIRED_AT_ADULTHOOD"
    | "DENY_GUARDIAN_SCOPE_INSUFFICIENT"
    | "DENY_CAREGIVER_RELATIONSHIP_INACTIVE"
    | "DENY_CAREGIVER_MISSING_CONSENT"
    | "DENY_FAMILY_MEMBERSHIP_INSUFFICIENT"
    | "DENY_PLATFORM_ADMIN_NO_DEFAULT_PATIENT_ACCESS"
    | "DENY_SUBSCRIPTION_NEVER_GRANTS_MEDICAL_ACCESS"
    | "DENY_BY_DEFAULT";
}

function isNotExpired(expiresAt: Date | null, now: Date): boolean {
  return expiresAt === null || expiresAt.getTime() > now.getTime();
}

function consentPurposesForAction(
  action: PatientAccessAction,
): readonly ConsentPurposeCode[] {
  switch (action) {
    case "PATIENT_PROFILE_READ":
      return [
        "PROFILE_VIEW",
        "CARE_COORDINATION",
        "CLINICAL_CONSULTATION",
        "EMERGENCY_PROFILE_VIEW",
      ];
    case "PATIENT_EMERGENCY_READ":
      return [
        "EMERGENCY_PROFILE_VIEW",
        "CARE_COORDINATION",
        "CLINICAL_CONSULTATION",
      ];
    case "PATIENT_BASELINE_READ":
      return [
        "EMERGENCY_PROFILE_VIEW",
        "CARE_COORDINATION",
        "CLINICAL_CONSULTATION",
      ];
    case "PATIENT_CLINICAL_RECORD_ACCESS":
      return ["CLINICAL_CONSULTATION"];
    case "PATIENT_PROFILE_WRITE":
    case "PATIENT_BASELINE_WRITE":
    case "PATIENT_CONSENT_MANAGE":
      return [];
  }
}

/**
 * Centralized, deny-by-default ReBAC evaluator for MediSphere patient subjects.
 *
 * Security Invariants:
 * 1. Family membership NEVER grants automatic medical or profile access.
 * 2. Commercial subscriptions NEVER grant clinical or cross-patient access.
 * 3. Platform admin roles NEVER grant default access to private patient records.
 * 4. Guardian authority applies ONLY to `GUARDIAN_MANAGED_MINOR` subjects with
 *    a `VERIFIED`, non-revoked, non-expired `GuardianRelationship`.
 * 5. Clinical access requires `liveMedicalServicesEnabled === true`, verified
 *    BMDC credentials, AND an active `CLINICAL_CONSULTATION` consent grant.
 */
export function evaluatePatientAccessDecision(
  input: EvaluatePatientAccessInput,
): PatientAccessDecision {
  const now = input.now ?? new Date();

  if (input.actor.accountStatus !== "ACTIVE" || !input.actor.emailVerified) {
    return {
      allowed: false,
      reasonCode: "DENY_INACTIVE_OR_UNVERIFIED_ACTOR",
    };
  }

  // 1. Self-owned patient subject (safety floor always preserved regardless of subscription)
  if (
    input.subject.userId !== null &&
    input.subject.userId === input.actor.userId
  ) {
    if (input.action === "PATIENT_CLINICAL_RECORD_ACCESS") {
      // Lawful own record access is always permitted when clinical module exists,
      // but clinical write/diagnosis/treatment remains gated separately.
      return { allowed: true, reasonCode: "ALLOW_SELF_OWNER" };
    }
    return { allowed: true, reasonCode: "ALLOW_SELF_OWNER" };
  }

  // 2. Verified Guardian authority for a GUARDIAN_MANAGED_MINOR
  if (
    input.guardianRelationship &&
    input.guardianRelationship.minorPatientId === input.subject.patientId &&
    input.guardianRelationship.guardianUserId === input.actor.userId &&
    input.subject.subjectType === "GUARDIAN_MANAGED_MINOR"
  ) {
    // Enforce calendar-aware adulthood boundary (age >= 18 stops minor guardian authority immediately)
    if (input.subject.dateOfBirth) {
      const subjectAgeYears = calculateAgeInYearsUtc(
        input.subject.dateOfBirth,
        now,
      );
      if (subjectAgeYears >= ADULT_AGE_THRESHOLD_YEARS) {
        return {
          allowed: false,
          reasonCode: "DENY_MINOR_GUARDIAN_EXPIRED_AT_ADULTHOOD",
        };
      }
    }

    const gr = input.guardianRelationship;
    if (gr.isDisputed) {
      return {
        allowed: false,
        reasonCode: "DENY_GUARDIAN_DISPUTED",
      };
    }

    const activeVerified =
      gr.verificationStatus === "VERIFIED" &&
      gr.revokedAt === null &&
      isNotExpired(gr.expiresAt, now);

    if (!activeVerified) {
      return {
        allowed: false,
        reasonCode: "DENY_GUARDIAN_NOT_VERIFIED_OR_INACTIVE",
      };
    }

    if (
      (input.action === "PATIENT_PROFILE_WRITE" ||
        input.action === "PATIENT_BASELINE_WRITE") &&
      !gr.canManageProfile
    ) {
      return {
        allowed: false,
        reasonCode: "DENY_GUARDIAN_SCOPE_INSUFFICIENT",
      };
    }

    if (input.action === "PATIENT_CONSENT_MANAGE" && !gr.canManageConsent) {
      return {
        allowed: false,
        reasonCode: "DENY_GUARDIAN_SCOPE_INSUFFICIENT",
      };
    }

    return { allowed: true, reasonCode: "ALLOW_VERIFIED_GUARDIAN" };
  }

  // 3. Clinical record access requires live clinical flag + verified BMDC doctor + explicit consent
  if (input.action === "PATIENT_CLINICAL_RECORD_ACCESS") {
    if (!input.liveMedicalServicesEnabled) {
      return {
        allowed: false,
        reasonCode: "DENY_CLINICAL_SERVICES_DISABLED",
      };
    }
    if (!input.actor.isVerifiedBmdcDoctor) {
      return {
        allowed: false,
        reasonCode: "DENY_UNVERIFIED_DOCTOR_CLINICAL",
      };
    }
    const hasClinicalConsent = input.consentGrants.some(
      (cg) =>
        cg.patientId === input.subject.patientId &&
        cg.granteeUserId === input.actor.userId &&
        cg.purpose === "CLINICAL_CONSULTATION" &&
        cg.status === "ACTIVE" &&
        cg.revokedAt === null &&
        isNotExpired(cg.expiresAt, now),
    );
    if (hasClinicalConsent) {
      return { allowed: true, reasonCode: "ALLOW_VERIFIED_CLINICAL_CONSENT" };
    }
    return { allowed: false, reasonCode: "DENY_BY_DEFAULT" };
  }

  // 4. Explicit non-clinical consent grant (for read-only delegated/caregiver/emergency views)
  const requiredPurposes = consentPurposesForAction(input.action);
  if (requiredPurposes.length > 0) {
    const matchingGrants = input.consentGrants.filter(
      (cg) =>
        cg.patientId === input.subject.patientId &&
        cg.granteeUserId === input.actor.userId &&
        cg.status === "ACTIVE" &&
        cg.revokedAt === null &&
        isNotExpired(cg.expiresAt, now) &&
        requiredPurposes.includes(cg.purpose),
    );

    if (matchingGrants.length > 0) {
      const caregiver = input.caregiverRelationship;
      const caregiverActive =
        caregiver !== null &&
        caregiver.caregiverUserId === input.actor.userId &&
        caregiver.status === "ACTIVE" &&
        caregiver.revokedAt === null &&
        (caregiver.suspendedAt ?? null) === null &&
        isNotExpired(caregiver.expiresAt, now);

      const hasValidGrant = matchingGrants.some((cg) => {
        if (cg.granteeType === "CAREGIVER_USER") {
          return caregiverActive;
        }
        if (
          caregiver &&
          caregiver.caregiverUserId === input.actor.userId &&
          (caregiver.status === "REVOKED" || caregiver.status === "SUSPENDED")
        ) {
          return false;
        }
        return true;
      });

      if (hasValidGrant) {
        return { allowed: true, reasonCode: "ALLOW_EXPLICIT_CONSENT" };
      }
      return {
        allowed: false,
        reasonCode: "DENY_CAREGIVER_RELATIONSHIP_INACTIVE",
      };
    }

    // Active caregiver relationship WITHOUT explicit consent MUST be denied
    if (
      input.caregiverRelationship &&
      input.caregiverRelationship.caregiverUserId === input.actor.userId
    ) {
      if (
        input.caregiverRelationship.status === "SUSPENDED" ||
        input.caregiverRelationship.status === "REVOKED" ||
        input.caregiverRelationship.status === "EXPIRED"
      ) {
        return {
          allowed: false,
          reasonCode: "DENY_CAREGIVER_RELATIONSHIP_INACTIVE",
        };
      }
      return {
        allowed: false,
        reasonCode: "DENY_CAREGIVER_MISSING_CONSENT",
      };
    }
  }

  // 5. Explicit diagnostic denial codes for core MediSphere privacy boundaries
  if (input.isSameFamilyMember) {
    return {
      allowed: false,
      reasonCode: "DENY_FAMILY_MEMBERSHIP_INSUFFICIENT",
    };
  }

  if (
    input.actor.platformRoles.some(
      (r) => r !== "NONE" && r.trim().length > 0,
    )
  ) {
    return {
      allowed: false,
      reasonCode: "DENY_PLATFORM_ADMIN_NO_DEFAULT_PATIENT_ACCESS",
    };
  }

  if (input.actor.hasActivePaidSubscription) {
    return {
      allowed: false,
      reasonCode: "DENY_SUBSCRIPTION_NEVER_GRANTS_MEDICAL_ACCESS",
    };
  }

  return { allowed: false, reasonCode: "DENY_BY_DEFAULT" };
}

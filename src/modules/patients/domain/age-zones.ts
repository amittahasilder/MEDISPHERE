import { AuthorizationError, ValidationError } from "@/platform/errors";

export type PatientAgeZone = "KIDS" | "ADULT" | "SENIOR";

export type PatientSubjectType =
  | "SELF_MANAGED_ADULT"
  | "GUARDIAN_MANAGED_MINOR"
  | "DEPENDENT_SENIOR";

export const ADULT_AGE_THRESHOLD_YEARS = 18;
export const SENIOR_AGE_THRESHOLD_YEARS = 60;

export interface AgeZoneExperienceDescriptor {
  readonly zone: PatientAgeZone;
  readonly minAgeYears: number;
  readonly maxAgeYears: number | null;
  readonly allowsIndependentAuth: boolean;
  readonly requiresVerifiedGuardian: boolean;
  readonly experienceFocus: string;
}

/**
 * Kids, Adult, and Senior Zones are patient experiences layered on top of
 * MediSphere's single global human identity — never separate authentication systems.
 */
export const AGE_ZONE_EXPERIENCE_CONFIG: Readonly<
  Record<PatientAgeZone, AgeZoneExperienceDescriptor>
> = Object.freeze({
  KIDS: Object.freeze({
    zone: "KIDS",
    minAgeYears: 0,
    maxAgeYears: 17,
    allowsIndependentAuth: false,
    requiresVerifiedGuardian: true,
    experienceFocus:
      "Guardian-managed pediatric profile, immunization/growth readiness, and emergency contact safety.",
  }),
  ADULT: Object.freeze({
    zone: "ADULT",
    minAgeYears: 18,
    maxAgeYears: 59,
    allowsIndependentAuth: true,
    requiresVerifiedGuardian: false,
    experienceFocus:
      "Self-managed patient identity, explicit consent controls, optional family workspace, and safety-floor records.",
  }),
  SENIOR: Object.freeze({
    zone: "SENIOR",
    minAgeYears: 60,
    maxAgeYears: null,
    allowsIndependentAuth: true,
    requiresVerifiedGuardian: false,
    experienceFocus:
      "High-readability accessible patient view, optional delegated caregiver coordination, and emergency readiness.",
  }),
});

/**
 * Computes exact whole years of age in UTC, accurately handling leap-year
 * birthdays (e.g., Feb 29 turns a year older on Mar 1 in non-leap years).
 */
export function calculateAgeInYearsUtc(
  dateOfBirth: Date,
  asOf: Date = new Date(),
): number {
  if (Number.isNaN(dateOfBirth.getTime()) || Number.isNaN(asOf.getTime())) {
    throw new ValidationError("dateOfBirth and asOf must be valid dates.");
  }

  const dobYear = dateOfBirth.getUTCFullYear();
  const dobMonth = dateOfBirth.getUTCMonth();
  const dobDay = dateOfBirth.getUTCDate();

  const refYear = asOf.getUTCFullYear();
  const refMonth = asOf.getUTCMonth();
  const refDay = asOf.getUTCDate();

  let age = refYear - dobYear;
  if (refMonth < dobMonth || (refMonth === dobMonth && refDay < dobDay)) {
    age -= 1;
  }

  if (age < 0) {
    throw new ValidationError("dateOfBirth cannot be in the future.");
  }
  return age;
}

export function deriveAgeZoneFromDob(
  dateOfBirth: Date,
  asOf: Date = new Date(),
): PatientAgeZone {
  const age = calculateAgeInYearsUtc(dateOfBirth, asOf);
  if (age < ADULT_AGE_THRESHOLD_YEARS) {
    return "KIDS";
  }
  if (age >= SENIOR_AGE_THRESHOLD_YEARS) {
    return "SENIOR";
  }
  return "ADULT";
}

/**
 * Enforces MediSphere's permanent rule: minors (< 18 years) cannot register
 * independent authentication accounts and must be managed by a verified guardian.
 */
export function assertEligibleForSelfRegistration(
  dateOfBirth: Date,
  asOf: Date = new Date(),
): { readonly ageYears: number; readonly ageZone: "ADULT" | "SENIOR" } {
  const ageYears = calculateAgeInYearsUtc(dateOfBirth, asOf);
  if (ageYears < ADULT_AGE_THRESHOLD_YEARS) {
    throw new AuthorizationError(
      "Independent minor registration is not permitted. Minors under 18 must be managed by a verified adult guardian.",
    );
  }
  return {
    ageYears,
    ageZone: ageYears >= SENIOR_AGE_THRESHOLD_YEARS ? "SENIOR" : "ADULT",
  };
}

/**
 * Validates that patient subject type, optional auth user linkage, and derived
 * age zone satisfy all STEP 07A invariants.
 */
export function assertValidPatientSubjectIdentity(params: {
  readonly subjectType: PatientSubjectType;
  readonly userId: string | null;
  readonly dateOfBirth: Date;
  readonly asOf?: Date;
}): { readonly ageYears: number; readonly ageZone: PatientAgeZone } {
  const ageYears = calculateAgeInYearsUtc(params.dateOfBirth, params.asOf);
  const ageZone = deriveAgeZoneFromDob(params.dateOfBirth, params.asOf);

  if (params.subjectType === "GUARDIAN_MANAGED_MINOR") {
    if (params.userId !== null) {
      throw new AuthorizationError(
        "Guardian-managed minor subjects cannot be linked to independent authentication credentials.",
      );
    }
    if (ageZone !== "KIDS") {
      throw new ValidationError(
        "GUARDIAN_MANAGED_MINOR requires a date of birth under 18 years old.",
      );
    }
  } else if (params.subjectType === "SELF_MANAGED_ADULT") {
    if (!params.userId) {
      throw new ValidationError(
        "SELF_MANAGED_ADULT requires a linked authenticated userId.",
      );
    }
    if (ageZone === "KIDS") {
      throw new AuthorizationError(
        "Minors under 18 cannot be registered as SELF_MANAGED_ADULT.",
      );
    }
  } else if (params.subjectType === "DEPENDENT_SENIOR") {
    if (ageZone !== "SENIOR") {
      throw new ValidationError(
        "DEPENDENT_SENIOR requires a date of birth of at least 60 years old.",
      );
    }
  }

  return { ageYears, ageZone };
}

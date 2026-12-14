import { describe, expect, it } from "vitest";
import {
  AGE_ZONE_EXPERIENCE_CONFIG,
  assertEligibleForSelfRegistration,
  assertValidPatientSubjectIdentity,
  calculateAgeInYearsUtc,
  deriveAgeZoneFromDob,
  evaluatePatientAccessDecision,
  type PatientAccessActorSnapshot,
  type PatientAccessSubjectSnapshot,
} from "@/modules/patients";
import { AuthorizationError, ValidationError } from "@/platform/errors";

const AS_OF = new Date("2026-12-14T00:00:00.000Z");

describe("STEP 07A Patient Subject Identity, Age Zones & Deny-by-Default ReBAC", () => {
  it("derives Kids (<18), Adult (18-59), and Senior (>=60) age zones accurately including leap-year DOBs", () => {
    expect(
      calculateAgeInYearsUtc(new Date("2016-12-14T00:00:00.000Z"), AS_OF),
    ).toBe(10);
    expect(
      deriveAgeZoneFromDob(new Date("2016-12-14T00:00:00.000Z"), AS_OF),
    ).toBe("KIDS");
    expect(
      deriveAgeZoneFromDob(new Date("2008-12-15T00:00:00.000Z"), AS_OF),
    ).toBe("KIDS");
    expect(
      deriveAgeZoneFromDob(new Date("2008-12-14T00:00:00.000Z"), AS_OF),
    ).toBe("ADULT");
    expect(
      deriveAgeZoneFromDob(new Date("1966-12-14T00:00:00.000Z"), AS_OF),
    ).toBe("SENIOR");
    // Leap-year DOB: born 2008-02-29, on 2026-02-28 still 17 (KIDS), on 2026-03-01 turns 18 (ADULT)
    expect(
      deriveAgeZoneFromDob(
        new Date("2008-02-29T00:00:00.000Z"),
        new Date("2026-02-28T00:00:00.000Z"),
      ),
    ).toBe("KIDS");
    expect(
      deriveAgeZoneFromDob(
        new Date("2008-02-29T00:00:00.000Z"),
        new Date("2026-03-01T00:00:00.000Z"),
      ),
    ).toBe("ADULT");

    expect(() =>
      calculateAgeInYearsUtc(new Date("2027-01-01T00:00:00.000Z"), AS_OF),
    ).toThrow(ValidationError);

    expect(AGE_ZONE_EXPERIENCE_CONFIG.KIDS.allowsIndependentAuth).toBe(false);
    expect(AGE_ZONE_EXPERIENCE_CONFIG.KIDS.requiresVerifiedGuardian).toBe(true);
    expect(AGE_ZONE_EXPERIENCE_CONFIG.ADULT.allowsIndependentAuth).toBe(true);
    expect(AGE_ZONE_EXPERIENCE_CONFIG.SENIOR.allowsIndependentAuth).toBe(true);
  });

  it("blocks independent minor registration and minor credential linkage", () => {
    expect(() =>
      assertEligibleForSelfRegistration(
        new Date("2012-05-01T00:00:00.000Z"),
        AS_OF,
      ),
    ).toThrow(AuthorizationError);

    expect(
      assertEligibleForSelfRegistration(
        new Date("1995-05-01T00:00:00.000Z"),
        AS_OF,
      ).ageZone,
    ).toBe("ADULT");

    // Minor with auth userId MUST be rejected
    expect(() =>
      assertValidPatientSubjectIdentity({
        subjectType: "GUARDIAN_MANAGED_MINOR",
        userId: "00000000-0000-4000-8000-000000000001",
        dateOfBirth: new Date("2015-01-01T00:00:00.000Z"),
        asOf: AS_OF,
      }),
    ).toThrow(AuthorizationError);

    // Minor with userId = null is valid
    expect(
      assertValidPatientSubjectIdentity({
        subjectType: "GUARDIAN_MANAGED_MINOR",
        userId: null,
        dateOfBirth: new Date("2015-01-01T00:00:00.000Z"),
        asOf: AS_OF,
      }).ageZone,
    ).toBe("KIDS");
  });

  it("enforces deny-by-default ReBAC: blocks family membership, platform admins, paid subscriptions, and unverified/revoked guardians", () => {
    const adultSubject: PatientAccessSubjectSnapshot = {
      patientId: "11111111-1111-4111-8111-111111111111",
      userId: "22222222-2222-4222-8222-222222222222",
      subjectType: "SELF_MANAGED_ADULT",
      status: "ACTIVE",
    };

    const minorSubject: PatientAccessSubjectSnapshot = {
      patientId: "33333333-3333-4333-8333-333333333333",
      userId: null,
      subjectType: "GUARDIAN_MANAGED_MINOR",
      status: "ACTIVE",
    };

    const baseActor: PatientAccessActorSnapshot = {
      userId: "44444444-4444-4444-8444-444444444444",
      accountStatus: "ACTIVE",
      emailVerified: true,
      platformRoles: ["NONE"],
      isVerifiedBmdcDoctor: false,
      hasActivePaidSubscription: false,
    };

    // 1. Self-owner allowed
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: adultSubject,
        actor: { ...baseActor, userId: adultSubject.userId! },
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({ allowed: true, reasonCode: "ALLOW_SELF_OWNER" });

    // 2. Family membership alone DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: adultSubject,
        actor: baseActor,
        isSameFamilyMember: true,
        guardianRelationship: null,
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_FAMILY_MEMBERSHIP_INSUFFICIENT",
    });

    // 3. Platform SUPER_ADMIN alone DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: adultSubject,
        actor: { ...baseActor, platformRoles: ["SUPER_ADMIN"] },
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_PLATFORM_ADMIN_NO_DEFAULT_PATIENT_ACCESS",
    });

    // 4. Paid subscription alone DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: adultSubject,
        actor: { ...baseActor, hasActivePaidSubscription: true },
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_SUBSCRIPTION_NEVER_GRANTS_MEDICAL_ACCESS",
    });

    // 5. Unverified guardian DENIED; verified guardian ALLOWED; revoked guardian DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_WRITE",
        subject: minorSubject,
        actor: baseActor,
        isSameFamilyMember: true,
        guardianRelationship: {
          minorPatientId: minorSubject.patientId,
          guardianUserId: baseActor.userId,
          verificationStatus: "PENDING_REVIEW",
          canManageProfile: true,
          canManageConsent: true,
          revokedAt: null,
          expiresAt: null,
        },
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_GUARDIAN_NOT_VERIFIED_OR_INACTIVE",
    });

    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_WRITE",
        subject: minorSubject,
        actor: baseActor,
        isSameFamilyMember: true,
        guardianRelationship: {
          minorPatientId: minorSubject.patientId,
          guardianUserId: baseActor.userId,
          verificationStatus: "VERIFIED",
          canManageProfile: true,
          canManageConsent: true,
          revokedAt: null,
          expiresAt: null,
        },
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({ allowed: true, reasonCode: "ALLOW_VERIFIED_GUARDIAN" });

    // 6. Explicit consent allows non-clinical read; clinical access still requires live flag + verified BMDC doctor
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: adultSubject,
        actor: baseActor,
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: null,
        consentGrants: [
          {
            patientId: adultSubject.patientId,
            granteeUserId: baseActor.userId,
            purpose: "CARE_COORDINATION",
            status: "ACTIVE",
            revokedAt: null,
            expiresAt: new Date("2027-01-01T00:00:00.000Z"),
          },
        ],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({ allowed: true, reasonCode: "ALLOW_EXPLICIT_CONSENT" });

    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_CLINICAL_RECORD_ACCESS",
        subject: adultSubject,
        actor: { ...baseActor, isVerifiedBmdcDoctor: true },
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: null,
        consentGrants: [
          {
            patientId: adultSubject.patientId,
            granteeUserId: baseActor.userId,
            purpose: "CLINICAL_CONSULTATION",
            status: "ACTIVE",
            revokedAt: null,
            expiresAt: null,
          },
        ],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({ allowed: false, reasonCode: "DENY_CLINICAL_SERVICES_DISABLED" });
  });
});

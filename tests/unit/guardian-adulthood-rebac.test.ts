import { describe, expect, it } from "vitest";
import {
  evaluatePatientAccessDecision,
  type PatientAccessActorSnapshot,
  type PatientAccessSubjectSnapshot,
} from "@/modules/patients";

const BASE_ACTOR: PatientAccessActorSnapshot = {
  userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  accountStatus: "ACTIVE",
  emailVerified: true,
  platformRoles: ["NONE"],
  isVerifiedBmdcDoctor: false,
  hasActivePaidSubscription: false,
};

describe("STEP 07C Guardian Dispute, Scope & Adulthood Boundary ReBAC", () => {
  it("fails closed when a verified guardian relationship is disputed, suspended, expired, or scope-limited", () => {
    const minor: PatientAccessSubjectSnapshot = {
      patientId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      userId: null,
      subjectType: "GUARDIAN_MANAGED_MINOR",
      dateOfBirth: new Date("2015-05-01T00:00:00.000Z"),
      status: "ACTIVE",
    };
    const asOf = new Date("2026-12-14T00:00:00.000Z");

    // Disputed -> DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_READ",
        subject: minor,
        actor: BASE_ACTOR,
        isSameFamilyMember: true,
        guardianRelationship: {
          minorPatientId: minor.patientId,
          guardianUserId: BASE_ACTOR.userId,
          verificationStatus: "VERIFIED",
          isDisputed: true,
          canManageProfile: true,
          canManageConsent: true,
          revokedAt: null,
          expiresAt: null,
        },
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: asOf,
      }),
    ).toEqual({ allowed: false, reasonCode: "DENY_GUARDIAN_DISPUTED" });

    // Suspended -> DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_READ",
        subject: minor,
        actor: BASE_ACTOR,
        isSameFamilyMember: true,
        guardianRelationship: {
          minorPatientId: minor.patientId,
          guardianUserId: BASE_ACTOR.userId,
          verificationStatus: "SUSPENDED",
          isDisputed: false,
          canManageProfile: true,
          canManageConsent: true,
          revokedAt: null,
          expiresAt: null,
        },
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: asOf,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_GUARDIAN_NOT_VERIFIED_OR_INACTIVE",
    });

    // Scope-limited VIEW_ONLY guardian cannot write profile
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_WRITE",
        subject: minor,
        actor: BASE_ACTOR,
        isSameFamilyMember: true,
        guardianRelationship: {
          minorPatientId: minor.patientId,
          guardianUserId: BASE_ACTOR.userId,
          verificationStatus: "VERIFIED",
          isDisputed: false,
          canManageProfile: false,
          canManageConsent: false,
          revokedAt: null,
          expiresAt: null,
        },
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: asOf,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_GUARDIAN_SCOPE_INSUFFICIENT",
    });
  });

  it("stops minor guardian authority immediately on the subject's 18th birthday even without a scheduler", () => {
    const dob = new Date("2008-12-14T00:00:00.000Z");
    const subject: PatientAccessSubjectSnapshot = {
      patientId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      userId: null,
      subjectType: "GUARDIAN_MANAGED_MINOR",
      dateOfBirth: dob,
      status: "ACTIVE",
    };

    const dayBefore18 = new Date("2026-12-13T23:59:59.000Z");
    const on18thBirthday = new Date("2026-12-14T00:00:00.000Z");

    const verifiedGuardian = {
      minorPatientId: subject.patientId,
      guardianUserId: BASE_ACTOR.userId,
      verificationStatus: "VERIFIED" as const,
      isDisputed: false,
      canManageProfile: true,
      canManageConsent: true,
      revokedAt: null,
      expiresAt: null,
    };

    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_READ",
        subject,
        actor: BASE_ACTOR,
        isSameFamilyMember: true,
        guardianRelationship: verifiedGuardian,
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: dayBefore18,
      }),
    ).toEqual({ allowed: true, reasonCode: "ALLOW_VERIFIED_GUARDIAN" });

    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_PROFILE_READ",
        subject,
        actor: BASE_ACTOR,
        isSameFamilyMember: true,
        guardianRelationship: verifiedGuardian,
        caregiverRelationship: null,
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: on18thBirthday,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_MINOR_GUARDIAN_EXPIRED_AT_ADULTHOOD",
    });
  });
});

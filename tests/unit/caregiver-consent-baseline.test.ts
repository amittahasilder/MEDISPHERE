import { describe, expect, it } from "vitest";
import {
  evaluatePatientAccessDecision,
  hashCaregiverInvitationToken,
  type PatientAccessActorSnapshot,
  type PatientAccessSubjectSnapshot,
} from "@/modules/patients";

const AS_OF = new Date("2026-12-21T00:00:00.000Z");

const SUBJECT: PatientAccessSubjectSnapshot = {
  patientId: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
  subjectType: "SELF_MANAGED_ADULT",
  dateOfBirth: new Date("1958-01-01T00:00:00.000Z"),
  status: "ACTIVE",
};

const CAREGIVER_ACTOR: PatientAccessActorSnapshot = {
  userId: "33333333-3333-4333-8333-333333333333",
  accountStatus: "ACTIVE",
  emailVerified: true,
  platformRoles: ["NONE"],
  isVerifiedBmdcDoctor: false,
  hasActivePaidSubscription: false,
};

describe("STEP 07D Caregiver Relationship, Consent & Token Security ReBAC", () => {
  it("hashes caregiver invitation tokens deterministically using SHA-256", () => {
    const raw = "synthetic_caregiver_token_0123456789abcdef";
    const h1 = hashCaregiverInvitationToken(raw);
    const h2 = hashCaregiverInvitationToken(raw);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
    expect(h1).not.toContain(raw);
  });

  it("denies active caregiver without explicit consent and denies suspended caregiver even with consent", () => {
    // Active caregiver with NO consent -> DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: SUBJECT,
        actor: CAREGIVER_ACTOR,
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: {
          patientId: SUBJECT.patientId,
          caregiverUserId: CAREGIVER_ACTOR.userId,
          status: "ACTIVE",
          scope: "CARE_COORDINATION",
          suspendedAt: null,
          revokedAt: null,
          expiresAt: null,
        },
        consentGrants: [],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_CAREGIVER_MISSING_CONSENT",
    });

    // Suspended caregiver WITH active consent -> DENIED
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: SUBJECT,
        actor: CAREGIVER_ACTOR,
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: {
          patientId: SUBJECT.patientId,
          caregiverUserId: CAREGIVER_ACTOR.userId,
          status: "SUSPENDED",
          scope: "CARE_COORDINATION",
          suspendedAt: AS_OF,
          revokedAt: null,
          expiresAt: null,
        },
        consentGrants: [
          {
            patientId: SUBJECT.patientId,
            granteeType: "CAREGIVER_USER",
            granteeUserId: CAREGIVER_ACTOR.userId,
            purpose: "CARE_COORDINATION",
            allowedCategories: ["ALLERGIES"],
            status: "ACTIVE",
            revokedAt: null,
            expiresAt: null,
          },
        ],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({
      allowed: false,
      reasonCode: "DENY_CAREGIVER_RELATIONSHIP_INACTIVE",
    });

    // Active caregiver WITH matching active consent -> ALLOWED (read only, NEVER write/consent manage)
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_BASELINE_READ",
        subject: SUBJECT,
        actor: CAREGIVER_ACTOR,
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: {
          patientId: SUBJECT.patientId,
          caregiverUserId: CAREGIVER_ACTOR.userId,
          status: "ACTIVE",
          scope: "CARE_COORDINATION",
          suspendedAt: null,
          revokedAt: null,
          expiresAt: null,
        },
        consentGrants: [
          {
            patientId: SUBJECT.patientId,
            granteeType: "CAREGIVER_USER",
            granteeUserId: CAREGIVER_ACTOR.userId,
            purpose: "CARE_COORDINATION",
            allowedCategories: ["ALLERGIES"],
            status: "ACTIVE",
            revokedAt: null,
            expiresAt: null,
          },
        ],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }),
    ).toEqual({ allowed: true, reasonCode: "ALLOW_EXPLICIT_CONSENT" });

    // Caregiver cannot escalate to write or onward consent delegation
    expect(
      evaluatePatientAccessDecision({
        action: "PATIENT_CONSENT_MANAGE",
        subject: SUBJECT,
        actor: CAREGIVER_ACTOR,
        isSameFamilyMember: false,
        guardianRelationship: null,
        caregiverRelationship: {
          patientId: SUBJECT.patientId,
          caregiverUserId: CAREGIVER_ACTOR.userId,
          status: "ACTIVE",
          scope: "FULL_DELEGATED_VIEW",
          suspendedAt: null,
          revokedAt: null,
          expiresAt: null,
        },
        consentGrants: [
          {
            patientId: SUBJECT.patientId,
            granteeType: "CAREGIVER_USER",
            granteeUserId: CAREGIVER_ACTOR.userId,
            purpose: "CARE_COORDINATION",
            allowedCategories: ["ALLERGIES"],
            status: "ACTIVE",
            revokedAt: null,
            expiresAt: null,
          },
        ],
        liveMedicalServicesEnabled: false,
        now: AS_OF,
      }).allowed,
    ).toBe(false);
  });
});

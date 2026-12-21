import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import { AuthorizationError, NotFoundError } from "@/platform/errors";
import {
  ALL_BASELINE_HEALTH_CATEGORIES,
  evaluatePatientAccessDecision,
  type BaselineHealthCategory,
  type PatientAccessAction,
  type PatientAccessDecision,
} from "./domain/rebac-policy";
import { recordDeniedPatientAccessAudit } from "./patient-audit-service";

export function requireActiveVerifiedPatientActor(
  actor: VerifiedAuthActor,
): void {
  if (actor.accountStatus !== "ACTIVE") {
    throw new AuthorizationError("Account must be ACTIVE to access patient services.");
  }
  if (!actor.emailVerified) {
    throw new AuthorizationError(
      "Verified email is required before accessing patient services.",
    );
  }
}

/**
 * Evaluates deny-by-default ReBAC for a target `patientId` against live
 * PostgreSQL relationships, recording out-of-band immutable audit events on denial.
 *
 * Security Invariants:
 * - Family membership, platform admin roles, and paid subscriptions NEVER grant
 *   cross-patient medical/profile access.
 * - Unverified, revoked, or expired guardian/caregiver/consent rows are denied.
 */
export const BASELINE_READ_ALLOWED_PURPOSES = Object.freeze([
  "EMERGENCY_PROFILE_VIEW",
  "CARE_COORDINATION",
  "CLINICAL_CONSULTATION",
  "FAMILY_WELLNESS_SUMMARY",
] as const);

export type BaselineReadAllowedPurpose =
  (typeof BASELINE_READ_ALLOWED_PURPOSES)[number];

export async function authorizePatientSubjectAccess(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly action: PatientAccessAction;
  readonly requestedPurpose?: string;
  readonly requestId: string;
  readonly now?: Date;
  readonly prisma?: PrismaClient;
}): Promise<{
  readonly decision: PatientAccessDecision;
  readonly patientUserId: string | null;
  readonly allowedBaselineCategories: readonly BaselineHealthCategory[];
}> {
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();
  const env = getServerEnv();
  const now = params.now ?? new Date();

  if (
    params.requestedPurpose !== undefined &&
    params.action === "PATIENT_BASELINE_READ" &&
    !(BASELINE_READ_ALLOWED_PURPOSES as readonly string[]).includes(
      params.requestedPurpose,
    )
  ) {
    throw new AuthorizationError(
      "Requested purpose is not authorized for baseline health summary access.",
    );
  }

  const snapshot = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const patient = await tx.patientProfile.findUnique({
        where: { id: params.patientId },
        select: {
          id: true,
          userId: true,
          subjectType: true,
          dateOfBirth: true,
          status: true,
        },
      });
      if (!patient) {
        return null;
      }

      const [guardianRel, caregiverRel, consentGrants, sameFamilyCount, paidSubCount] =
        await Promise.all([
          tx.guardianRelationship.findUnique({
            where: {
              minorPatientId_guardianUserId: {
                minorPatientId: patient.id,
                guardianUserId: params.actor.userId,
              },
            },
          }),
          tx.caregiverRelationship.findUnique({
            where: {
              patientId_caregiverUserId: {
                patientId: patient.id,
                caregiverUserId: params.actor.userId,
              },
            },
          }),
          tx.patientConsentGrant.findMany({
            where: {
              patientId: patient.id,
              granteeUserId: params.actor.userId,
              status: "ACTIVE",
              revokedAt: null,
              ...(params.requestedPurpose
                ? { purpose: params.requestedPurpose as never }
                : {}),
            },
          }),
          tx.familyMember.count({
            where: {
              userId: params.actor.userId,
              status: "ACTIVE",
              familyGroup: {
                members: {
                  some: {
                    patientId: patient.id,
                    status: "ACTIVE",
                  },
                },
              },
            },
          }),
          tx.subscription.count({
            where: {
              ownerUserId: params.actor.userId,
              status: { in: ["ACTIVE", "TRIALING"] },
              plan: { tierCode: { not: "FREE" } },
            },
          }),
        ]);

      return {
        patient,
        guardianRel,
        caregiverRel,
        consentGrants,
        isSameFamilyMember: sameFamilyCount > 0,
        hasActivePaidSubscription: paidSubCount > 0,
      };
    },
  );

  if (!snapshot) {
    throw new NotFoundError("Patient profile was not found.");
  }

  const decision = evaluatePatientAccessDecision({
    action: params.action,
    subject: {
      patientId: snapshot.patient.id,
      userId: snapshot.patient.userId,
      subjectType: snapshot.patient.subjectType,
      dateOfBirth: snapshot.patient.dateOfBirth,
      status: snapshot.patient.status,
    },
    actor: {
      userId: params.actor.userId,
      accountStatus: params.actor.accountStatus,
      emailVerified: params.actor.emailVerified,
      platformRoles: params.actor.platformRoles,
      isVerifiedBmdcDoctor: params.actor.doctorVerificationStatus === "VERIFIED",
      hasActivePaidSubscription: snapshot.hasActivePaidSubscription,
    },
    isSameFamilyMember: snapshot.isSameFamilyMember,
    guardianRelationship: snapshot.guardianRel
      ? {
          minorPatientId: snapshot.guardianRel.minorPatientId,
          guardianUserId: snapshot.guardianRel.guardianUserId,
          verificationStatus: snapshot.guardianRel.verificationStatus,
          isDisputed: snapshot.guardianRel.isDisputed,
          canManageProfile: snapshot.guardianRel.canManageProfile,
          canManageConsent: snapshot.guardianRel.canManageConsent,
          revokedAt: snapshot.guardianRel.revokedAt,
          expiresAt: snapshot.guardianRel.expiresAt,
        }
      : null,
    caregiverRelationship: snapshot.caregiverRel
      ? {
          patientId: snapshot.caregiverRel.patientId,
          caregiverUserId: snapshot.caregiverRel.caregiverUserId,
          status: snapshot.caregiverRel.status,
          scope: snapshot.caregiverRel.scope,
          suspendedAt: snapshot.caregiverRel.suspendedAt,
          revokedAt: snapshot.caregiverRel.revokedAt,
          expiresAt: snapshot.caregiverRel.expiresAt,
        }
      : null,
    consentGrants: snapshot.consentGrants.map((cg) => ({
      patientId: cg.patientId,
      granteeType: cg.granteeType,
      granteeUserId: cg.granteeUserId,
      purpose: cg.purpose,
      allowedCategories: cg.allowedCategories,
      status: cg.status,
      revokedAt: cg.revokedAt,
      expiresAt: cg.expiresAt,
    })),
    liveMedicalServicesEnabled: env.LIVE_MEDICAL_SERVICES_ENABLED,
    now,
  });

  if (!decision.allowed) {
    await recordDeniedPatientAccessAudit({
      patientId: snapshot.patient.id,
      actorUserId: params.actor.userId,
      action: params.action,
      reasonCode: decision.reasonCode,
      requestId: params.requestId,
      prisma,
    });
    throw new AuthorizationError(
      `Access denied to patient subject (${decision.reasonCode}).`,
    );
  }

  // Compute field-level baseline category allowlist (never relying on RLS alone)
  let allowedBaselineCategories: readonly BaselineHealthCategory[] = [];
  if (
    decision.reasonCode === "ALLOW_SELF_OWNER" ||
    decision.reasonCode === "ALLOW_VERIFIED_GUARDIAN"
  ) {
    allowedBaselineCategories = ALL_BASELINE_HEALTH_CATEGORIES;
  } else if (
    decision.reasonCode === "ALLOW_EXPLICIT_CONSENT" ||
    decision.reasonCode === "ALLOW_VERIFIED_CLINICAL_CONSENT"
  ) {
    const activeGrants = snapshot.consentGrants.filter(
      (cg) =>
        cg.status === "ACTIVE" &&
        cg.revokedAt === null &&
        (cg.expiresAt === null || cg.expiresAt.getTime() > now.getTime()),
    );
    const union = new Set<BaselineHealthCategory>();
    for (const grant of activeGrants) {
      for (const cat of grant.allowedCategories) {
        if (
          (ALL_BASELINE_HEALTH_CATEGORIES as readonly string[]).includes(cat)
        ) {
          union.add(cat as BaselineHealthCategory);
        }
      }
    }
    allowedBaselineCategories = Array.from(union);
  }

  return {
    decision,
    patientUserId: snapshot.patient.userId,
    allowedBaselineCategories,
  };
}

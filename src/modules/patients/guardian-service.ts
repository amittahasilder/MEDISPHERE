import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  requirePlatformPermission,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withUserAccountTransaction,
} from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import {
  ADULT_AGE_THRESHOLD_YEARS,
  assertValidPatientSubjectIdentity,
  calculateAgeInYearsUtc,
} from "./domain/age-zones";
import { writePatientAccessAuditInTx } from "./patient-audit-service";
import {
  authorizePatientSubjectAccess,
  requireActiveVerifiedPatientActor,
} from "./patient-authorization";

const createMinorSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160),
    displayName: z.string().trim().min(1).max(120).optional(),
    dateOfBirth: z.coerce.date(),
    biologicalSex: z
      .enum(["FEMALE", "MALE", "INTERSEX", "PREFER_NOT_TO_SAY"])
      .default("PREFER_NOT_TO_SAY"),
    bloodGroup: z
      .enum([
        "A_POS",
        "A_NEG",
        "B_POS",
        "B_NEG",
        "AB_POS",
        "AB_NEG",
        "O_POS",
        "O_NEG",
        "UNKNOWN",
      ])
      .default("UNKNOWN"),
    preferredLocale: z.enum(["EN_BD", "BN_BD"]).default("EN_BD"),
    relationshipType: z.enum([
      "MOTHER",
      "FATHER",
      "LEGAL_GUARDIAN",
      "COURT_APPOINTED",
    ]),
    authorityScope: z
      .enum(["FULL_PARENTAL", "EMERGENCY_AND_CARE", "VIEW_ONLY"])
      .default("FULL_PARENTAL"),
    verificationEvidenceNote: z.string().trim().min(5).max(500),
    expiresAt: z.coerce.date().optional(),
  })
  .strict();

const additionalGuardianRequestSchema = z
  .object({
    minorPatientId: z.string().uuid(),
    relationshipType: z.enum([
      "MOTHER",
      "FATHER",
      "LEGAL_GUARDIAN",
      "COURT_APPOINTED",
    ]),
    authorityScope: z
      .enum(["FULL_PARENTAL", "EMERGENCY_AND_CARE", "VIEW_ONLY"])
      .default("EMERGENCY_AND_CARE"),
    canManageProfile: z.boolean().default(true),
    canManageConsent: z.boolean().default(false),
    verificationEvidenceNote: z.string().trim().min(5).max(500),
    expiresAt: z.coerce.date().optional(),
  })
  .strict();

const updateMinorProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).nullable().optional(),
    biologicalSex: z
      .enum(["FEMALE", "MALE", "INTERSEX", "PREFER_NOT_TO_SAY"])
      .optional(),
    bloodGroup: z
      .enum([
        "A_POS",
        "A_NEG",
        "B_POS",
        "B_NEG",
        "AB_POS",
        "AB_NEG",
        "O_POS",
        "O_NEG",
        "UNKNOWN",
      ])
      .optional(),
    preferredLocale: z.enum(["EN_BD", "BN_BD"]).optional(),
    addressLine: z.string().trim().min(2).max(320).nullable().optional(),
    district: z.string().trim().min(2).max(100).nullable().optional(),
    division: z.string().trim().min(2).max(100).nullable().optional(),
  })
  .strict();

const reviewGuardianSchema = z
  .object({
    decision: z.enum(["VERIFY", "REJECT", "REQUEST_INFO"]),
    reviewNote: z.string().trim().min(5).max(500),
    canManageProfile: z.boolean().optional(),
    canManageConsent: z.boolean().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
  })
  .strict();

const suspendOrRevokeSchema = z
  .object({
    action: z.enum(["SUSPEND", "REVOKE"]),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

const disputeSchema = z
  .object({
    reason: z.string().trim().min(8).max(500),
  })
  .strict();

/**
 * Creates a guardian-managed minor patient (`userId = null`, `ageZone = "KIDS"`)
 * and an initial `PENDING_REVIEW` guardian authority application.
 * - Never creates independent authentication credentials for the minor.
 * - Pending guardian does NOT receive private profile/medical access until
 *   independently verified by an MFA-authenticated compliance reviewer.
 * - Returns minimal onboarding metadata ONLY.
 */
export async function createGuardianManagedMinor(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = createMinorSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const now = params.now ?? new Date();

  const { ageZone } = assertValidPatientSubjectIdentity({
    subjectType: "GUARDIAN_MANAGED_MINOR",
    userId: null,
    dateOfBirth: data.dateOfBirth,
    asOf: now,
  });

  if (data.expiresAt && data.expiresAt.getTime() <= now.getTime()) {
    throw new ValidationError("Guardian authority expiry must be in the future.");
  }

  const prisma = params.prisma ?? getPrismaClient();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const minor = await tx.patientProfile.create({
        data: {
          userId: null,
          subjectType: "GUARDIAN_MANAGED_MINOR",
          ageZone,
          status: "ACTIVE",
          fullName: data.fullName,
          displayName: data.displayName ?? null,
          dateOfBirth: data.dateOfBirth,
          biologicalSex: data.biologicalSex,
          bloodGroup: data.bloodGroup,
          preferredLocale: data.preferredLocale,
          adulthoodTransitionStatus: "NOT_APPLICABLE",
          createdByUserId: params.actor.userId,
        },
      });

      const guardianRel = await tx.guardianRelationship.create({
        data: {
          minorPatientId: minor.id,
          guardianUserId: params.actor.userId,
          relationshipType: data.relationshipType,
          verificationStatus: "PENDING_REVIEW",
          authorityScope: data.authorityScope,
          canManageProfile: data.authorityScope !== "VIEW_ONLY",
          canManageConsent: data.authorityScope === "FULL_PARENTAL",
          grantedByUserId: params.actor.userId,
          verificationEvidenceNote: data.verificationEvidenceNote,
          expiresAt: data.expiresAt ?? null,
        },
      });

      await tx.guardianVerificationEvent.create({
        data: {
          guardianRelationshipId: guardianRel.id,
          actorUserId: params.actor.userId,
          eventType: "APPLIED",
          fromStatus: null,
          toStatus: "PENDING_REVIEW",
          reason: "Initial guardian authority application submitted.",
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: minor.id,
        actorUserId: params.actor.userId,
        action: "MINOR_PATIENT_CREATED_PENDING_GUARDIAN",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          guardianRelationshipId: guardianRel.id,
          verificationStatus: "PENDING_REVIEW",
          hasAuthCredentials: false,
        },
      });

      // Minimal onboarding metadata ONLY before independent compliance verification
      return {
        minorPatientId: minor.id,
        guardianRelationshipId: guardianRel.id,
        verificationStatus: guardianRel.verificationStatus,
        ageZone: minor.ageZone,
        hasPrivateAccessYet: false as const,
      };
    },
  );
}

/**
 * Allows another verified adult to apply for independent guardian authority
 * over an existing minor subject. Existing guardians NEVER self-verify another
 * guardian; each guardian relationship is independently reviewed.
 */
export async function requestAdditionalGuardianAuthority(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = additionalGuardianRequestSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const now = params.now ?? new Date();
  if (data.expiresAt && data.expiresAt.getTime() <= now.getTime()) {
    throw new ValidationError("Guardian authority expiry must be in the future.");
  }
  const prisma = params.prisma ?? getPrismaClient();

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const minor = await tx.patientProfile.findUnique({
          where: { id: data.minorPatientId },
          select: { id: true, subjectType: true, dateOfBirth: true },
        });
        if (!minor || minor.subjectType !== "GUARDIAN_MANAGED_MINOR") {
          throw new NotFoundError("Guardian-managed minor subject was not found.");
        }
        if (
          calculateAgeInYearsUtc(minor.dateOfBirth, now) >=
          ADULT_AGE_THRESHOLD_YEARS
        ) {
          throw new ConflictError(
            "Minor guardian authority cannot be requested for a subject who has reached adulthood.",
          );
        }

        const existing = await tx.guardianRelationship.findUnique({
          where: {
            minorPatientId_guardianUserId: {
              minorPatientId: minor.id,
              guardianUserId: params.actor.userId,
            },
          },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictError(
            "A guardian relationship record already exists for this guardian and minor.",
          );
        }

        const rel = await tx.guardianRelationship.create({
          data: {
            minorPatientId: minor.id,
            guardianUserId: params.actor.userId,
            relationshipType: data.relationshipType,
            verificationStatus: "PENDING_REVIEW",
            authorityScope: data.authorityScope,
            canManageProfile:
              data.authorityScope === "VIEW_ONLY" ? false : data.canManageProfile,
            canManageConsent:
              data.authorityScope === "FULL_PARENTAL"
                ? data.canManageConsent
                : false,
            grantedByUserId: params.actor.userId,
            verificationEvidenceNote: data.verificationEvidenceNote,
            expiresAt: data.expiresAt ?? null,
          },
        });

        await tx.guardianVerificationEvent.create({
          data: {
            guardianRelationshipId: rel.id,
            actorUserId: params.actor.userId,
            eventType: "APPLIED",
            fromStatus: null,
            toStatus: "PENDING_REVIEW",
            reason: "Independent co-guardian authority application submitted.",
            requestId: params.requestId,
          },
        });

        await writePatientAccessAuditInTx(tx, {
          patientId: minor.id,
          actorUserId: params.actor.userId,
          action: "ADDITIONAL_GUARDIAN_REQUESTED",
          outcome: "ALLOWED",
          reasonCode: "ALLOW_SELF_OWNER",
          requestId: params.requestId,
          metadata: { guardianRelationshipId: rel.id },
        });

        return {
          guardianRelationshipId: rel.id,
          minorPatientId: minor.id,
          verificationStatus: rel.verificationStatus,
          hasPrivateAccessYet: false as const,
        };
      },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ConflictError(
        "A guardian relationship record already exists for this guardian and minor.",
      );
    }
    throw error;
  }
}

/**
 * Lists ONLY currently authorized dependents for the authenticated guardian
 * (enforced by PostgreSQL FORCE RLS: VERIFIED, non-disputed, non-revoked,
 * non-expired, and subject age < 18).
 */
export async function listAuthorizedDependents(params: {
  readonly actor: VerifiedAuthActor;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const minors = await withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientProfile.findMany({
        where: {
          subjectType: "GUARDIAN_MANAGED_MINOR",
          userId: null,
        },
        include: {
          guardians: {
            where: { guardianUserId: params.actor.userId },
            select: {
              id: true,
              relationshipType: true,
              verificationStatus: true,
              authorityScope: true,
              canManageProfile: true,
              canManageConsent: true,
              isDisputed: true,
              expiresAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
  );

  return minors.filter(
    (m) =>
      calculateAgeInYearsUtc(m.dateOfBirth, now) < ADULT_AGE_THRESHOLD_YEARS,
  );
}

export async function getMinorProfileForGuardian(params: {
  readonly actor: VerifiedAuthActor;
  readonly minorPatientId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.minorPatientId).success) {
    throw new ValidationError("minorPatientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.minorPatientId,
    action: "PATIENT_PROFILE_READ",
    requestId: params.requestId,
    now,
    prisma,
  });

  const minor = await withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientProfile.findUnique({
        where: { id: params.minorPatientId },
      }),
  );
  if (!minor) {
    throw new NotFoundError("Authorized minor profile was not found.");
  }
  return minor;
}

export async function updateMinorProfileForGuardian(params: {
  readonly actor: VerifiedAuthActor;
  readonly minorPatientId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.minorPatientId).success) {
    throw new ValidationError("minorPatientId must be a valid UUID.");
  }
  const parsed = updateMinorProfileSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.minorPatientId,
    action: "PATIENT_PROFILE_WRITE",
    requestId: params.requestId,
    now,
    prisma,
  });

  const data = parsed.data;
  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const updated = await tx.patientProfile.update({
        where: { id: params.minorPatientId },
        data: {
          ...(data.displayName !== undefined
            ? { displayName: data.displayName }
            : {}),
          ...(data.biologicalSex !== undefined
            ? { biologicalSex: data.biologicalSex }
            : {}),
          ...(data.bloodGroup !== undefined
            ? { bloodGroup: data.bloodGroup }
            : {}),
          ...(data.preferredLocale !== undefined
            ? { preferredLocale: data.preferredLocale }
            : {}),
          ...(data.addressLine !== undefined
            ? { addressLine: data.addressLine }
            : {}),
          ...(data.district !== undefined ? { district: data.district } : {}),
          ...(data.division !== undefined ? { division: data.division } : {}),
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: updated.id,
        actorUserId: params.actor.userId,
        action: "MINOR_PROFILE_UPDATED_BY_GUARDIAN",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_VERIFIED_GUARDIAN",
        requestId: params.requestId,
        metadata: { updatedFields: Object.keys(data).join(",") },
      });

      return updated;
    },
  );
}

/**
 * Restricted compliance verification queue — returns ONLY guardian application
 * metadata (NEVER private patient medical/baseline records).
 */
export async function listGuardianVerificationQueue(params: {
  readonly actor: VerifiedAuthActor;
  readonly status?:
    | "PENDING_REVIEW"
    | "ADDITIONAL_INFO_REQUIRED"
    | "VERIFIED"
    | "REJECTED"
    | "SUSPENDED"
    | "REVOKED"
    | "EXPIRED";
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_QUEUE_READ,
    { requestId: params.requestId, prisma },
  );

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.guardianRelationship.findMany({
        where: params.status ? { verificationStatus: params.status } : {},
        select: {
          id: true,
          minorPatientId: true,
          guardianUserId: true,
          relationshipType: true,
          verificationStatus: true,
          authorityScope: true,
          isDisputed: true,
          disputeReason: true,
          verificationEvidenceNote: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
  );
}

/**
 * Compliance review decision for a guardian authority application.
 * Requires compliance permission + MFA + recent authentication.
 * Strictly blocks self-approval.
 */
export async function reviewGuardianApplication(params: {
  readonly actor: VerifiedAuthActor;
  readonly guardianRelationshipId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.guardianRelationshipId).success) {
    throw new ValidationError("guardianRelationshipId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
    { requireRecentAuth: true, requestId: params.requestId, prisma },
  );

  const parsed = reviewGuardianSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.guardian_relationships
        WHERE id = ${params.guardianRelationshipId}::uuid FOR UPDATE
      `;
      const rel = await tx.guardianRelationship.findUnique({
        where: { id: params.guardianRelationshipId },
      });
      if (!rel) {
        throw new NotFoundError("Guardian relationship application was not found.");
      }
      if (
        rel.guardianUserId === params.actor.userId ||
        rel.grantedByUserId === params.actor.userId
      ) {
        throw new AuthorizationError(
          "Self-approval of guardian authority applications is strictly prohibited.",
        );
      }
      if (
        rel.verificationStatus !== "PENDING_REVIEW" &&
        rel.verificationStatus !== "ADDITIONAL_INFO_REQUIRED"
      ) {
        throw new ConflictError(
          `Guardian application in status ${rel.verificationStatus} cannot be reviewed.`,
        );
      }

      const nextStatus =
        data.decision === "VERIFY"
          ? "VERIFIED"
          : data.decision === "REJECT"
            ? "REJECTED"
            : "ADDITIONAL_INFO_REQUIRED";

      const updated = await tx.guardianRelationship.update({
        where: { id: rel.id },
        data: {
          verificationStatus: nextStatus,
          reviewedByUserId: params.actor.userId,
          reviewNote: data.reviewNote,
          ...(nextStatus === "VERIFIED" ? { verifiedAt: now } : {}),
          ...(data.canManageProfile !== undefined
            ? { canManageProfile: data.canManageProfile }
            : {}),
          ...(data.canManageConsent !== undefined
            ? { canManageConsent: data.canManageConsent }
            : {}),
          ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
        },
      });

      await tx.guardianVerificationEvent.create({
        data: {
          guardianRelationshipId: rel.id,
          actorUserId: params.actor.userId,
          eventType:
            nextStatus === "VERIFIED"
              ? "VERIFIED"
              : nextStatus === "REJECTED"
                ? "REJECTED"
                : "REQUESTED_INFO",
          fromStatus: rel.verificationStatus,
          toStatus: nextStatus,
          reason: data.reviewNote,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: rel.minorPatientId,
        actorUserId: params.actor.userId,
        action: `GUARDIAN_APPLICATION_${nextStatus}`,
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          guardianRelationshipId: rel.id,
          fromStatus: rel.verificationStatus,
          toStatus: nextStatus,
        },
      });

      return updated;
    },
  );
}

/**
 * Immediate suspension or revocation of guardian authority.
 * - Compliance reviewer (with MFA + recent auth) may SUSPEND or REVOKE.
 * - Guardian themselves may voluntarily REVOKE their own authority.
 */
export async function suspendOrRevokeGuardianAuthority(params: {
  readonly actor: VerifiedAuthActor;
  readonly guardianRelationshipId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.guardianRelationshipId).success) {
    throw new ValidationError("guardianRelationshipId must be a valid UUID.");
  }
  const parsed = suspendOrRevokeSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const preCheck = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.guardianRelationship.findUnique({
        where: { id: params.guardianRelationshipId },
        select: { id: true, guardianUserId: true },
      }),
  );
  if (!preCheck) {
    throw new NotFoundError("Guardian relationship was not found.");
  }

  const isSelfRelinquish =
    data.action === "REVOKE" && preCheck.guardianUserId === params.actor.userId;
  if (!isSelfRelinquish) {
    await requirePlatformPermission(
      params.actor,
      PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
      { requireRecentAuth: true, requestId: params.requestId, prisma },
    );
  } else {
    requireActiveVerifiedPatientActor(params.actor);
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const rel = await tx.guardianRelationship.findUniqueOrThrow({
        where: { id: params.guardianRelationshipId },
      });
      if (rel.verificationStatus === "REVOKED") {
        throw new ConflictError("Guardian relationship is already revoked.");
      }

      const nextStatus = data.action === "REVOKE" ? "REVOKED" : "SUSPENDED";
      const updated = await tx.guardianRelationship.update({
        where: { id: rel.id },
        data: {
          verificationStatus: nextStatus,
          ...(nextStatus === "REVOKED"
            ? { revokedAt: now, revocationReason: data.reason }
            : { reviewNote: data.reason }),
        },
      });

      await tx.guardianVerificationEvent.create({
        data: {
          guardianRelationshipId: rel.id,
          actorUserId: params.actor.userId,
          eventType: nextStatus,
          fromStatus: rel.verificationStatus,
          toStatus: nextStatus,
          reason: data.reason,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: rel.minorPatientId,
        actorUserId: params.actor.userId,
        action: `GUARDIAN_AUTHORITY_${nextStatus}`,
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { guardianRelationshipId: rel.id },
      });

      return updated;
    },
  );
}

/**
 * Flags a guardian dispute, immediately failing closed in BOTH ReBAC and
 * PostgreSQL FORCE RLS (`is_disputed = true`) until resolved by compliance.
 */
export async function flagGuardianDispute(params: {
  readonly actor: VerifiedAuthActor;
  readonly guardianRelationshipId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.guardianRelationshipId).success) {
    throw new ValidationError("guardianRelationshipId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();

  const parsed = disputeSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }

  const isComplianceActor = params.actor.platformRoles.some(
    (r) =>
      r === "COMPLIANCE_ADMIN" ||
      r === "SUPER_ADMIN" ||
      r === "PLATFORM_ADMIN",
  );
  if (isComplianceActor) {
    await requirePlatformPermission(
      params.actor,
      PLATFORM_PERMISSIONS.GUARDIAN_VERIFICATION_REVIEW,
      { requireRecentAuth: true, requestId: params.requestId, prisma },
    );
  } else {
    requireActiveVerifiedPatientActor(params.actor);
    const linked = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const target = await tx.guardianRelationship.findUnique({
          where: { id: params.guardianRelationshipId },
          select: { id: true, minorPatientId: true, guardianUserId: true },
        });
        if (!target) return null;
        if (target.guardianUserId === params.actor.userId) return target;
        const coGuardian = await tx.guardianRelationship.findFirst({
          where: {
            minorPatientId: target.minorPatientId,
            guardianUserId: params.actor.userId,
            verificationStatus: { in: ["VERIFIED", "PENDING_REVIEW"] },
          },
          select: { id: true },
        });
        return coGuardian ? target : "FORBIDDEN";
      },
    );
    if (linked === null) {
      throw new NotFoundError("Guardian relationship was not found.");
    }
    if (linked === "FORBIDDEN") {
      throw new AuthorizationError(
        "Only an authorized guardian of this minor or a compliance administrator can report a guardian dispute.",
      );
    }
  }
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const rel = await tx.guardianRelationship.findUnique({
        where: { id: params.guardianRelationshipId },
      });
      if (!rel) {
        throw new NotFoundError("Guardian relationship was not found.");
      }

      const updated = await tx.guardianRelationship.update({
        where: { id: rel.id },
        data: {
          isDisputed: true,
          disputedAt: now,
          disputeReason: parsed.data.reason,
        },
      });

      await tx.guardianVerificationEvent.create({
        data: {
          guardianRelationshipId: rel.id,
          actorUserId: params.actor.userId,
          eventType: "DISPUTED",
          fromStatus: rel.verificationStatus,
          toStatus: rel.verificationStatus,
          reason: parsed.data.reason,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: rel.minorPatientId,
        actorUserId: params.actor.userId,
        action: "GUARDIAN_DISPUTE_FLAGGED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { guardianRelationshipId: rel.id },
      });

      return updated;
    },
  );
}

export async function listGuardianVerificationHistory(params: {
  readonly actor: VerifiedAuthActor;
  readonly guardianRelationshipId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.guardianRelationshipId).success) {
    throw new ValidationError("guardianRelationshipId must be a valid UUID.");
  }
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const rel = await tx.guardianRelationship.findUnique({
        where: { id: params.guardianRelationshipId },
        select: { id: true, guardianUserId: true },
      });
      if (!rel) {
        throw new NotFoundError("Guardian relationship was not found.");
      }
      const isCompliance = params.actor.platformRoles.some(
        (r) => r === "COMPLIANCE_ADMIN" || r === "SUPER_ADMIN",
      );
      if (!isCompliance && rel.guardianUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "You are not authorized to view this guardian verification history.",
        );
      }
      return tx.guardianVerificationEvent.findMany({
        where: { guardianRelationshipId: rel.id },
        orderBy: { occurredAt: "asc" },
      });
    },
  );
}

/**
 * Lists guardian relationships belonging to the authenticated actor (or for a
 * specific minor if the actor is an authorized guardian of that minor).
 */
export async function listGuardianRelationships(params: {
  readonly actor: VerifiedAuthActor;
  readonly minorPatientId?: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (
    params.minorPatientId &&
    !z.string().uuid().safeParse(params.minorPatientId).success
  ) {
    throw new ValidationError("minorPatientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const take = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const skip = Math.max(params.offset ?? 0, 0);

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      if (params.minorPatientId) {
        const actorRel = await tx.guardianRelationship.findFirst({
          where: {
            minorPatientId: params.minorPatientId,
            guardianUserId: params.actor.userId,
          },
          select: { id: true, verificationStatus: true },
        });
        if (!actorRel) {
          throw new AuthorizationError(
            "You are not authorized to list guardian relationships for this minor.",
          );
        }
        return tx.guardianRelationship.findMany({
          where: {
            minorPatientId: params.minorPatientId,
            ...(actorRel.verificationStatus === "VERIFIED"
              ? {}
              : { guardianUserId: params.actor.userId }),
          },
          select: {
            id: true,
            minorPatientId: true,
            guardianUserId: true,
            relationshipType: true,
            verificationStatus: true,
            authorityScope: true,
            isDisputed: true,
            expiresAt: true,
            verifiedAt: true,
            revokedAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { createdAt: "desc" },
          take,
          skip,
        });
      }

      return tx.guardianRelationship.findMany({
        where: { guardianUserId: params.actor.userId },
        select: {
          id: true,
          minorPatientId: true,
          guardianUserId: true,
          relationshipType: true,
          verificationStatus: true,
          authorityScope: true,
          isDisputed: true,
          expiresAt: true,
          verifiedAt: true,
          revokedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take,
        skip,
      });
    },
  );
}

/**
 * Retrieves verification status metadata for a single guardian relationship.
 */
export async function getGuardianRelationshipStatus(params: {
  readonly actor: VerifiedAuthActor;
  readonly guardianRelationshipId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.guardianRelationshipId).success) {
    throw new ValidationError("guardianRelationshipId must be a valid UUID.");
  }
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const rel = await tx.guardianRelationship.findUnique({
        where: { id: params.guardianRelationshipId },
        select: {
          id: true,
          minorPatientId: true,
          guardianUserId: true,
          relationshipType: true,
          verificationStatus: true,
          authorityScope: true,
          isDisputed: true,
          disputeReason: true,
          reviewNote: true,
          expiresAt: true,
          verifiedAt: true,
          revokedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!rel) {
        throw new NotFoundError("Guardian relationship was not found.");
      }
      const isCompliance = params.actor.platformRoles.some(
        (r) =>
          r === "COMPLIANCE_ADMIN" ||
          r === "SUPER_ADMIN" ||
          r === "PLATFORM_ADMIN",
      );
      if (!isCompliance && rel.guardianUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "You are not authorized to view this guardian relationship status.",
        );
      }
      return rel;
    },
  );
}

/**
 * Evaluates adulthood transition eligibility (>= 18 years) without deleting
 * any historical records or automatically linking any authentication account.
 */
export async function evaluateAdulthoodTransitionEligibility(params: {
  readonly actor: VerifiedAuthActor;
  readonly minorPatientId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.minorPatientId).success) {
    throw new ValidationError("minorPatientId must be a valid UUID.");
  }
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const subject = await tx.patientProfile.findUnique({
        where: { id: params.minorPatientId },
        select: {
          id: true,
          subjectType: true,
          userId: true,
          dateOfBirth: true,
          adulthoodTransitionStatus: true,
        },
      });
      if (!subject || subject.subjectType !== "GUARDIAN_MANAGED_MINOR") {
        throw new NotFoundError("Minor patient subject was not found.");
      }

      const ageYears = calculateAgeInYearsUtc(subject.dateOfBirth, now);
      const isEligible = ageYears >= ADULT_AGE_THRESHOLD_YEARS;

      let status = subject.adulthoodTransitionStatus;
      if (isEligible && status === "NOT_APPLICABLE") {
        const updated = await tx.patientProfile.update({
          where: { id: subject.id },
          data: { adulthoodTransitionStatus: "ELIGIBLE_PENDING_REVIEW" },
          select: { adulthoodTransitionStatus: true },
        });
        status = updated.adulthoodTransitionStatus;

        await writePatientAccessAuditInTx(tx, {
          patientId: subject.id,
          actorUserId: params.actor.userId,
          action: "ADULTHOOD_TRANSITION_ELIGIBLE",
          outcome: "ALLOWED",
          reasonCode: "DENY_MINOR_GUARDIAN_EXPIRED_AT_ADULTHOOD",
          requestId: params.requestId,
          metadata: { ageYears, autoLinkedAuth: false },
        });
      }

      return {
        patientId: subject.id,
        ageYears,
        eligibleForAdulthoodTransition: isEligible,
        minorGuardianAuthorityActive: !isEligible,
        adulthoodTransitionStatus: status,
        autoLinkedAccount: false as const,
      };
    },
  );
}

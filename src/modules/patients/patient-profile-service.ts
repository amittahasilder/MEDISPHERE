import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import {
  requireRecentAuthentication,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withUserAccountTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import {
  AGE_ZONE_EXPERIENCE_CONFIG,
  assertEligibleForSelfRegistration,
  deriveAgeZoneFromDob,
} from "./domain/age-zones";
import { writePatientAccessAuditInTx } from "./patient-audit-service";
import {
  authorizePatientSubjectAccess,
  requireActiveVerifiedPatientActor,
} from "./patient-authorization";

const createAdultPatientProfileSchema = z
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
    phone: z.string().trim().min(6).max(32).optional(),
    addressLine: z.string().trim().min(2).max(320).optional(),
    district: z.string().trim().min(2).max(100).optional(),
    division: z.string().trim().min(2).max(100).optional(),
  })
  .strict();

/**
 * Strict field allowlist for generic patient profile updates.
 * Intentionally EXCLUDES `userId`, `subjectType`, `ageZone`, `dateOfBirth`,
 * `fullName` (sensitive identity), `status`, `createdByUserId`, and roles.
 */
const updatePatientProfileSchema = z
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
    phone: z.string().trim().min(6).max(32).nullable().optional(),
    addressLine: z.string().trim().min(2).max(320).nullable().optional(),
    district: z.string().trim().min(2).max(100).nullable().optional(),
    division: z.string().trim().min(2).max(100).nullable().optional(),
  })
  .strict();

const sensitiveIdentityCorrectionSchema = z
  .object({
    fullName: z.string().trim().min(2).max(160).optional(),
    dateOfBirth: z.coerce.date().optional(),
    correctionReason: z.string().trim().min(8).max(500),
  })
  .strict()
  .refine((v) => v.fullName !== undefined || v.dateOfBirth !== undefined, {
    message: "At least one of fullName or dateOfBirth must be provided.",
  });

export interface PatientProfileCompletion {
  readonly percent: number;
  readonly completedFields: readonly string[];
  readonly missingFields: readonly string[];
}

export function computePatientProfileCompletion(profile: {
  readonly fullName: string;
  readonly dateOfBirth: Date;
  readonly biologicalSex: string;
  readonly bloodGroup: string;
  readonly phone: string | null;
  readonly addressLine: string | null;
  readonly district: string | null;
  readonly emergencyContactsCount?: number;
}): PatientProfileCompletion {
  const checks: Array<{ key: string; complete: boolean }> = [
    { key: "fullName", complete: profile.fullName.trim().length > 0 },
    { key: "dateOfBirth", complete: !Number.isNaN(profile.dateOfBirth.getTime()) },
    {
      key: "biologicalSex",
      complete: profile.biologicalSex !== "PREFER_NOT_TO_SAY",
    },
    { key: "bloodGroup", complete: profile.bloodGroup !== "UNKNOWN" },
    { key: "phone", complete: Boolean(profile.phone?.trim()) },
    { key: "addressLine", complete: Boolean(profile.addressLine?.trim()) },
    { key: "district", complete: Boolean(profile.district?.trim()) },
    {
      key: "emergencyContact",
      complete: (profile.emergencyContactsCount ?? 0) > 0,
    },
  ];
  const completedFields = checks.filter((c) => c.complete).map((c) => c.key);
  const missingFields = checks.filter((c) => !c.complete).map((c) => c.key);
  const percent = Math.round((completedFields.length / checks.length) * 100);
  return { percent, completedFields, missingFields };
}

/**
 * Creates the authenticated user's independent adult/senior patient profile.
 * - Rejects minors (< 18) cleanly (no independent minor registration).
 * - Prevents duplicate independent patient profiles for the same user.
 * - Executes under `withUserAccountTransaction` with PostgreSQL `FORCE RLS`.
 */
export async function createAdultPatientProfile(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = createAdultPatientProfileSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const now = params.now ?? new Date();
  const { ageYears, ageZone } = assertEligibleForSelfRegistration(
    data.dateOfBirth,
    now,
  );
  const prisma = params.prisma ?? getPrismaClient();

  try {
    return await withUserAccountTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PATIENT",
        requestId: params.requestId,
      },
      async (tx) => {
        const existing = await tx.patientProfile.findUnique({
          where: { userId: params.actor.userId },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictError(
            "An independent patient profile already exists for this account.",
          );
        }

        const created = await tx.patientProfile.create({
          data: {
            userId: params.actor.userId,
            subjectType: "SELF_MANAGED_ADULT",
            ageZone,
            status: "ACTIVE",
            fullName: data.fullName,
            displayName: data.displayName ?? null,
            dateOfBirth: data.dateOfBirth,
            biologicalSex: data.biologicalSex,
            bloodGroup: data.bloodGroup,
            preferredLocale: data.preferredLocale,
            phone: data.phone ?? null,
            addressLine: data.addressLine ?? null,
            district: data.district ?? null,
            division: data.division ?? null,
            createdByUserId: params.actor.userId,
          },
        });

        await writePatientAccessAuditInTx(tx, {
          patientId: created.id,
          actorUserId: params.actor.userId,
          action: "PATIENT_PROFILE_CREATED",
          outcome: "ALLOWED",
          reasonCode: "ALLOW_SELF_OWNER",
          requestId: params.requestId,
          metadata: {
            subjectType: created.subjectType,
            ageZone: created.ageZone,
          },
        });

        return {
          profile: created,
          derivedAgeYears: ageYears,
          experienceConfig: AGE_ZONE_EXPERIENCE_CONFIG[created.ageZone],
          timezone: "Asia/Dhaka" as const,
          completion: computePatientProfileCompletion({
            ...created,
            emergencyContactsCount: 0,
          }),
        };
      },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ConflictError(
        "An independent patient profile already exists for this account.",
      );
    }
    throw error;
  }
}

export async function getMyPatientProfile(params: {
  readonly actor: VerifiedAuthActor;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const profile = await withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientProfile.findUnique({
        where: { userId: params.actor.userId },
        include: {
          _count: { select: { emergencyContacts: true } },
        },
      }),
  );

  if (!profile) {
    return null;
  }

  const currentAgeZone = deriveAgeZoneFromDob(profile.dateOfBirth, now);
  return {
    profile,
    currentAgeZone,
    experienceConfig: AGE_ZONE_EXPERIENCE_CONFIG[currentAgeZone],
    timezone: "Asia/Dhaka" as const,
    isEditable: profile.status === "ACTIVE",
    completion: computePatientProfileCompletion({
      ...profile,
      emergencyContactsCount: profile._count.emergencyContacts,
    }),
  };
}

export async function getPatientProfileById(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_PROFILE_READ",
    requestId: params.requestId,
    now,
    prisma,
  });

  const profile = await withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientProfile.findUnique({
        where: { id: params.patientId },
        include: { _count: { select: { emergencyContacts: true } } },
      }),
  );

  if (!profile) {
    throw new NotFoundError("Patient profile was not found.");
  }

  const currentAgeZone = deriveAgeZoneFromDob(profile.dateOfBirth, now);
  return {
    profile,
    currentAgeZone,
    experienceConfig: AGE_ZONE_EXPERIENCE_CONFIG[currentAgeZone],
    timezone: "Asia/Dhaka" as const,
    isEditable: profile.status === "ACTIVE",
    completion: computePatientProfileCompletion({
      ...profile,
      emergencyContactsCount: profile._count.emergencyContacts,
    }),
  };
}

export async function updatePatientProfile(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const parsed = updatePatientProfileSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }

  const prisma = params.prisma ?? getPrismaClient();
  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_PROFILE_WRITE",
    requestId: params.requestId,
    prisma,
  });

  const data = parsed.data;
  const changedFields = Object.keys(data);
  if (changedFields.length === 0) {
    throw new ValidationError("No permitted profile fields provided for update.");
  }

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.patientProfile.findUnique({
        where: { id: params.patientId },
        select: { id: true, status: true },
      });
      if (!existing) {
        throw new NotFoundError("Patient profile was not found.");
      }
      if (existing.status !== "ACTIVE") {
        throw new AuthorizationError(
          `Cannot modify patient profile in status ${existing.status}.`,
        );
      }

      const updated = await tx.patientProfile.update({
        where: { id: params.patientId },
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
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.addressLine !== undefined
            ? { addressLine: data.addressLine }
            : {}),
          ...(data.district !== undefined ? { district: data.district } : {}),
          ...(data.division !== undefined ? { division: data.division } : {}),
        },
        include: { _count: { select: { emergencyContacts: true } } },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: updated.id,
        actorUserId: params.actor.userId,
        action: "PATIENT_PROFILE_UPDATED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          updatedFieldCount: changedFields.length,
          fields: changedFields.join(","),
        },
      });

      return {
        profile: updated,
        completion: computePatientProfileCompletion({
          ...updated,
          emergencyContactsCount: updated._count.emergencyContacts,
        }),
      };
    },
  );
}

/**
 * Separately authorized & audited sensitive identity / date-of-birth correction.
 * Requires recent authentication and explicit reason; prevents converting an
 * adult authenticated account into a minor (`< 18`).
 */
export async function correctPatientSensitiveIdentity(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  requireRecentAuthentication(params.actor);

  const parsed = sensitiveIdentityCorrectionSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const now = params.now ?? new Date();
  const prisma = params.prisma ?? getPrismaClient();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_PROFILE_WRITE",
    requestId: params.requestId,
    now,
    prisma,
  });

  let nextAgeZone: "ADULT" | "SENIOR" | undefined;
  if (data.dateOfBirth !== undefined) {
    nextAgeZone = assertEligibleForSelfRegistration(
      data.dateOfBirth,
      now,
    ).ageZone;
  }

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.patientProfile.findUnique({
        where: { id: params.patientId },
      });
      if (!existing) {
        throw new NotFoundError("Patient profile was not found.");
      }
      if (existing.status !== "ACTIVE") {
        throw new AuthorizationError(
          `Cannot correct identity for profile in status ${existing.status}.`,
        );
      }

      const updated = await tx.patientProfile.update({
        where: { id: params.patientId },
        data: {
          ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
          ...(data.dateOfBirth !== undefined && nextAgeZone !== undefined
            ? {
                dateOfBirth: data.dateOfBirth,
                ageZone: nextAgeZone,
              }
            : {}),
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: updated.id,
        actorUserId: params.actor.userId,
        action: "PATIENT_SENSITIVE_IDENTITY_CORRECTED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          changedFullName: data.fullName !== undefined,
          changedDateOfBirth: data.dateOfBirth !== undefined,
          resultingAgeZone: updated.ageZone,
        },
      });

      return updated;
    },
  );
}

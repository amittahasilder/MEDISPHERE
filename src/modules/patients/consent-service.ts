import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import {
  ALL_BASELINE_HEALTH_CATEGORIES,
  type BaselineHealthCategory,
} from "./domain/rebac-policy";
import { writePatientAccessAuditInTx } from "./patient-audit-service";
import { authorizePatientSubjectAccess } from "./patient-authorization";

const grantConsentSchema = z
  .object({
    patientId: z.string().uuid(),
    granteeType: z.enum(["USER", "DOCTOR_USER", "ORGANIZATION", "CAREGIVER_USER"]),
    granteeUserId: z.string().uuid().optional(),
    granteeOrganizationId: z.string().uuid().optional(),
    purpose: z.enum([
      "PROFILE_VIEW",
      "EMERGENCY_PROFILE_VIEW",
      "CARE_COORDINATION",
      "CLINICAL_CONSULTATION",
      "FAMILY_WELLNESS_SUMMARY",
    ]),
    allowedCategories: z
      .array(
        z.enum([
          "BLOOD_GROUP",
          "ALLERGIES",
          "MEDICATIONS",
          "CONDITIONS",
          "EMERGENCY_NOTES",
        ]),
      )
      .min(1)
      .max(ALL_BASELINE_HEALTH_CATEGORIES.length),
    expiresAt: z.coerce.date().optional(),
  })
  .strict();

const revokeConsentSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

/**
 * Issues an explicit, purpose-scoped, category-scoped patient consent grant.
 * - Authorized ONLY for the patient owner or a verified guardian with
 *   `canManageConsent = true` (prevents onward delegation & unauthorized escalation).
 * - Blocks self-issued grants (`granteeUserId === actor.userId`).
 * - When `granteeType === "CAREGIVER_USER"`, requires an existing ACTIVE,
 *   non-suspended, non-revoked, non-expired `CaregiverRelationship`.
 * - Subscription-independent safety/privacy control.
 */
export async function grantPatientConsent(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = grantConsentSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const now = params.now ?? new Date();

  if (data.granteeType === "ORGANIZATION") {
    if (!data.granteeOrganizationId || data.granteeUserId) {
      throw new ValidationError(
        "ORGANIZATION consent requires granteeOrganizationId and must not include granteeUserId.",
      );
    }
  } else {
    if (!data.granteeUserId || data.granteeOrganizationId) {
      throw new ValidationError(
        `${data.granteeType} consent requires granteeUserId and must not include granteeOrganizationId.`,
      );
    }
    if (data.granteeUserId === params.actor.userId) {
      throw new AuthorizationError(
        "Self-issued consent grants are prohibited.",
      );
    }
  }

  if (data.expiresAt && data.expiresAt.getTime() <= now.getTime()) {
    throw new ValidationError("Consent expiration must be in the future.");
  }

  const prisma = params.prisma ?? getPrismaClient();

  // Only patient owner or verified guardian (canManageConsent) may grant consent
  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: data.patientId,
    action: "PATIENT_CONSENT_MANAGE",
    requestId: params.requestId,
    now,
    prisma,
  });

  const uniqueCategories: BaselineHealthCategory[] = Array.from(
    new Set(data.allowedCategories),
  );

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.patients WHERE id = ${data.patientId}::uuid FOR UPDATE
      `;

      let caregiverRelationshipId: string | null = null;
      if (data.granteeType === "CAREGIVER_USER" && data.granteeUserId) {
        const caregiverRel = await tx.caregiverRelationship.findUnique({
          where: {
            patientId_caregiverUserId: {
              patientId: data.patientId,
              caregiverUserId: data.granteeUserId,
            },
          },
        });
        const isActiveCaregiver =
          caregiverRel !== null &&
          caregiverRel.status === "ACTIVE" &&
          caregiverRel.revokedAt === null &&
          caregiverRel.suspendedAt === null &&
          (caregiverRel.expiresAt === null ||
            caregiverRel.expiresAt.getTime() > now.getTime());

        if (!isActiveCaregiver) {
          throw new AuthorizationError(
            "An active, non-suspended caregiver relationship is required before granting caregiver consent.",
          );
        }
        caregiverRelationshipId = caregiverRel.id;
      }

      const duplicate = await tx.patientConsentGrant.findFirst({
        where: {
          patientId: data.patientId,
          granteeType: data.granteeType,
          granteeUserId: data.granteeUserId ?? null,
          granteeOrganizationId: data.granteeOrganizationId ?? null,
          purpose: data.purpose,
          status: "ACTIVE",
          revokedAt: null,
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictError(
          "An active consent grant already exists for this grantee and purpose.",
        );
      }

      const grant = await tx.patientConsentGrant.create({
        data: {
          patientId: data.patientId,
          granteeType: data.granteeType,
          granteeUserId: data.granteeUserId ?? null,
          granteeOrganizationId: data.granteeOrganizationId ?? null,
          caregiverRelationshipId,
          purpose: data.purpose,
          allowedCategories: uniqueCategories,
          status: "ACTIVE",
          grantedByUserId: params.actor.userId,
          grantedAt: now,
          expiresAt: data.expiresAt ?? null,
        },
      });

      await tx.patientConsentEvent.create({
        data: {
          consentGrantId: grant.id,
          actorUserId: params.actor.userId,
          eventType: "GRANTED",
          fromStatus: null,
          toStatus: "ACTIVE",
          reason: `Granted ${grant.purpose} for categories: ${uniqueCategories.join(",")}`,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: data.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_CONSENT_GRANTED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          consentGrantId: grant.id,
          purpose: grant.purpose,
          categoryCount: uniqueCategories.length,
        },
      });

      return grant;
    },
  );
}

/**
 * Immediately revokes an active consent grant under row lock (`FOR UPDATE`).
 * Subsequent requests immediately lose both application ReBAC and PostgreSQL
 * FORCE RLS visibility. Subscription-independent safety/privacy control.
 */
export async function revokePatientConsent(params: {
  readonly actor: VerifiedAuthActor;
  readonly consentGrantId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.consentGrantId).success) {
    throw new ValidationError("consentGrantId must be a valid UUID.");
  }
  const parsed = revokeConsentSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const lookup = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientConsentGrant.findUnique({
        where: { id: params.consentGrantId },
        select: { id: true, patientId: true },
      }),
  );
  if (!lookup) {
    throw new NotFoundError("Consent grant was not found.");
  }

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: lookup.patientId,
    action: "PATIENT_CONSENT_MANAGE",
    requestId: params.requestId,
    now,
    prisma,
  });

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.patient_consent_grants
        WHERE id = ${params.consentGrantId}::uuid FOR UPDATE
      `;
      const grant = await tx.patientConsentGrant.findUniqueOrThrow({
        where: { id: params.consentGrantId },
      });
      if (grant.status === "REVOKED") {
        throw new ConflictError("Consent grant is already revoked.");
      }

      const updated = await tx.patientConsentGrant.update({
        where: { id: grant.id },
        data: {
          status: "REVOKED",
          revokedAt: now,
          revocationReason: parsed.data.reason,
        },
      });

      await tx.patientConsentEvent.create({
        data: {
          consentGrantId: grant.id,
          actorUserId: params.actor.userId,
          eventType: "REVOKED",
          fromStatus: grant.status,
          toStatus: "REVOKED",
          reason: parsed.data.reason,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: grant.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_CONSENT_REVOKED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { consentGrantId: grant.id },
      });

      return updated;
    },
  );
}

export async function listPatientConsents(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly statusFilter?: "ACTIVE" | "HISTORICAL" | "ALL";
  readonly limit?: number;
  readonly offset?: number;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const take = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const skip = Math.max(params.offset ?? 0, 0);
  const now = params.now ?? new Date();
  const filter = params.statusFilter ?? "ALL";

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_CONSENT_MANAGE",
    requestId: params.requestId,
    prisma,
  });

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientConsentGrant.findMany({
        where: {
          patientId: params.patientId,
          ...(filter === "ACTIVE"
            ? {
                status: "ACTIVE" as const,
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
              }
            : filter === "HISTORICAL"
              ? {
                  OR: [
                    { status: { not: "ACTIVE" as const } },
                    { revokedAt: { not: null } },
                    { expiresAt: { lte: now } },
                  ],
                }
              : {}),
        },
        include: {
          events: { orderBy: { occurredAt: "asc" } },
        },
        orderBy: { grantedAt: "desc" },
        take,
        skip,
      }),
  );
}

/**
 * Retrieves a single consent grant for an authorized patient owner or verified guardian.
 */
export async function getPatientConsentById(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly consentGrantId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  if (!z.string().uuid().safeParse(params.consentGrantId).success) {
    throw new ValidationError("consentGrantId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_CONSENT_MANAGE",
    requestId: params.requestId,
    prisma,
  });

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const grant = await tx.patientConsentGrant.findUnique({
        where: { id: params.consentGrantId },
        include: { events: { orderBy: { occurredAt: "asc" } } },
      });
      if (!grant || grant.patientId !== params.patientId) {
        throw new NotFoundError("Consent grant was not found.");
      }
      return grant;
    },
  );
}

const revokeRecipientConsentsSchema = z
  .object({
    granteeUserId: z.string().uuid(),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

/**
 * Revokes ALL active consent grants for a specific recipient user on a patient.
 * Safety-floor operation: always works independently of subscription status.
 */
export async function revokeAllConsentsForRecipient(params: {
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
  const parsed = revokeRecipientConsentsSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_CONSENT_MANAGE",
    requestId: params.requestId,
    prisma,
  });

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const activeGrants = await tx.patientConsentGrant.findMany({
        where: {
          patientId: params.patientId,
          granteeUserId: parsed.data.granteeUserId,
          status: "ACTIVE",
        },
        select: { id: true },
      });

      if (activeGrants.length === 0) {
        return {
          patientId: params.patientId,
          granteeUserId: parsed.data.granteeUserId,
          revokedCount: 0,
        };
      }

      const ids = activeGrants.map((g) => g.id);
      await tx.patientConsentGrant.updateMany({
        where: { id: { in: ids }, status: "ACTIVE" },
        data: {
          status: "REVOKED",
          revokedAt: now,
          revocationReason: parsed.data.reason,
        },
      });

      await tx.patientConsentEvent.createMany({
        data: ids.map((id) => ({
          consentGrantId: id,
          actorUserId: params.actor.userId,
          eventType: "REVOKED",
          fromStatus: "ACTIVE",
          toStatus: "REVOKED",
          reason: parsed.data.reason,
          requestId: params.requestId,
        })),
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: params.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_CONSENT_RECIPIENT_REVOKED_ALL",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          granteeUserId: parsed.data.granteeUserId,
          revokedCount: ids.length,
        },
      });

      return {
        patientId: params.patientId,
        granteeUserId: parsed.data.granteeUserId,
        revokedCount: ids.length,
      };
    },
  );
}

import "server-only";
import {
  Prisma,
  type DoctorVerificationStatus as PrismaDoctorVerificationStatus,
  type PrismaClient,
} from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  requirePlatformPermission,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import { doctorApplicationSchema, doctorReviewSchema } from "./validation";

export async function getMyDoctorVerificationProfile(params: {
  readonly actor: VerifiedAuthActor;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  return prisma.doctorApplication.findUnique({
    where: { userId: params.actor.userId },
    include: {
      verificationEvents: {
        orderBy: { occurredAt: "desc" },
        take: 25,
      },
    },
  });
}

/**
 * Submits or updates a healthcare professional's BMDC verification application.
 *
 * Security Invariants:
 * - Applications strictly enter `PENDING_REVIEW` and are NEVER self-approved.
 * - Subscriptions NEVER modify doctor verification status.
 * - MediSphere prepares synthetic BMDC credential records; no live external
 *   regulatory registry API integration is claimed.
 * - Even after approval (`VERIFIED`), live medical services remain gated by
 *   `LIVE_MEDICAL_SERVICES_ENABLED=false`.
 */
export async function submitDoctorVerificationApplication(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = doctorApplicationSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ??
        "Invalid doctor credential application.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.doctorApplication.findUnique({
        where: { userId: params.actor.userId },
      });

      if (existing?.verificationStatus === "REVOKED") {
        throw new AuthorizationError(
          "Revoked doctor credential applications require compliance reinstatement review.",
        );
      }

      const previousStatus = existing?.verificationStatus ?? null;

      const updated = existing
        ? await tx.doctorApplication.update({
            where: { id: existing.id },
            data: {
              bmdcRegistrationNumber: data.bmdcRegistrationNumber,
              registrationAuthority: data.registrationAuthority,
              specialty: data.specialty,
              qualifications: data.qualifications as Prisma.InputJsonValue,
              practiceAddress: data.practiceAddress,
              credentialMetadata: (data.credentialMetadata ?? {
                syntheticTestRecord: true,
              }) as Prisma.InputJsonValue,
              verificationStatus: "PENDING_REVIEW",
              rejectionReason: null,
            },
          })
        : await tx.doctorApplication.create({
            data: {
              userId: params.actor.userId,
              bmdcRegistrationNumber: data.bmdcRegistrationNumber,
              registrationAuthority: data.registrationAuthority,
              specialty: data.specialty,
              qualifications: data.qualifications as Prisma.InputJsonValue,
              practiceAddress: data.practiceAddress,
              credentialMetadata: (data.credentialMetadata ?? {
                syntheticTestRecord: true,
              }) as Prisma.InputJsonValue,
              verificationStatus: "PENDING_REVIEW",
            },
          });

      await tx.doctorVerificationEvent.create({
        data: {
          doctorApplicationId: updated.id,
          action: existing ? "APPLICATION_UPDATED" : "APPLICATION_SUBMITTED",
          previousStatus,
          newStatus: "PENDING_REVIEW",
          reviewerUserId: params.actor.userId,
          evidenceSummary: `${data.registrationAuthority} application submitted`,
          requestId: params.requestId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "DOCTOR_APPLICATION_SUBMITTED",
        category: "DOCTOR_VERIFICATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "doctor_application",
        targetId: updated.id,
        actorScope: "SYSTEM",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          authority: data.registrationAuthority,
          specialty: data.specialty,
        },
      });

      return updated;
    },
  );
}

export async function listDoctorVerificationQueue(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_QUEUE_READ,
    {
      requestId: params.requestId,
      prisma,
    },
  );

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const [applications, events] = await Promise.all([
        tx.doctorApplication.findMany({
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                emailVerified: true,
                accountStatus: true,
              },
            },
          },
          orderBy: { updatedAt: "desc" },
          take: 100,
        }),
        tx.doctorVerificationEvent.findMany({
          include: {
            reviewer: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
          orderBy: { occurredAt: "desc" },
          take: 100,
        }),
      ]);

      return { applications, events };
    },
  );
}

/**
 * Compliance review of a doctor BMDC application.
 *
 * Security Invariants:
 * - Requires MFA-verified `COMPLIANCE_ADMIN` or `SUPER_ADMIN` (`PLATFORM_ADMIN`) + recent auth.
 * - Explicitly forbids self-approval / self-review (`application.userId === actor.userId`).
 * - Writes append-only `DoctorVerificationEvent` and immutable `audit_events` atomically.
 */
export async function reviewDoctorApplication(params: {
  readonly actor: VerifiedAuthActor;
  readonly applicationId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.DOCTOR_VERIFICATION_REVIEW,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = doctorReviewSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid doctor verification decision.",
    );
  }

  const { action, evidenceSummary, reason, reviewerNotes } = parsed.data;
  if (
    (action === "REJECT" || action === "SUSPEND" || action === "REVOKE") &&
    (!reason || reason.trim().length < 3)
  ) {
    throw new ValidationError(
      `A reason is required for doctor verification action "${action}".`,
    );
  }
  if (action === "REQUEST_INFO" && (!reviewerNotes || reviewerNotes.trim().length < 3)) {
    throw new ValidationError(
      "Additional information notes are required when requesting more evidence.",
    );
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const app = await tx.doctorApplication.findUnique({
        where: { id: params.applicationId },
      });
      if (!app) {
        throw new NotFoundError("Doctor verification application was not found.");
      }

      if (app.userId === params.actor.userId) {
        throw new AuthorizationError(
          "Compliance reviewers cannot verify, approve, or modify their own doctor credential application.",
        );
      }

      let nextStatus: PrismaDoctorVerificationStatus;
      let eventType:
        | "DOCTOR_INFO_REQUESTED"
        | "DOCTOR_VERIFIED"
        | "DOCTOR_REJECTED"
        | "DOCTOR_SUSPENDED"
        | "DOCTOR_REVOKED";

      const now = new Date();

      switch (action) {
        case "REQUEST_INFO":
          if (app.verificationStatus === "REVOKED") {
            throw new ConflictError("Cannot request info on a revoked application.");
          }
          nextStatus = "PENDING_REVIEW";
          eventType = "DOCTOR_INFO_REQUESTED";
          break;
        case "APPROVE":
          if (
            app.verificationStatus !== "PENDING_REVIEW" &&
            app.verificationStatus !== "SUSPENDED"
          ) {
            throw new ConflictError(
              `Cannot approve doctor application from status "${app.verificationStatus}".`,
            );
          }
          if (!app.bmdcRegistrationNumber) {
            throw new ValidationError(
              "Doctor application cannot be approved without a BMDC registration number.",
            );
          }
          nextStatus = "VERIFIED";
          eventType = "DOCTOR_VERIFIED";
          break;
        case "REJECT":
          nextStatus = "REJECTED";
          eventType = "DOCTOR_REJECTED";
          break;
        case "SUSPEND":
          if (app.verificationStatus !== "VERIFIED") {
            throw new ConflictError(
              "Only verified doctors can be suspended.",
            );
          }
          nextStatus = "SUSPENDED";
          eventType = "DOCTOR_SUSPENDED";
          break;
        case "REVOKE":
          nextStatus = "REVOKED";
          eventType = "DOCTOR_REVOKED";
          break;
      }

      const updated = await tx.doctorApplication.update({
        where: { id: app.id },
        data: {
          verificationStatus: nextStatus,
          reviewedByUserId: params.actor.userId,
          reviewedAt: now,
          ...(action === "REQUEST_INFO"
            ? { additionalInfoNotes: reviewerNotes ?? null }
            : {}),
          ...(reviewerNotes !== undefined ? { reviewerNotes } : {}),
          ...(action === "REJECT" ? { rejectionReason: reason ?? null } : {}),
          ...(action === "APPROVE" ? { verifiedAt: now, suspendedAt: null } : {}),
          ...(action === "SUSPEND" ? { suspendedAt: now } : {}),
          ...(action === "REVOKE" ? { revokedAt: now } : {}),
        },
      });

      await tx.doctorVerificationEvent.create({
        data: {
          doctorApplicationId: app.id,
          action,
          previousStatus: app.verificationStatus,
          newStatus: nextStatus,
          reviewerUserId: params.actor.userId,
          evidenceSummary: evidenceSummary ?? null,
          reason: reason ?? reviewerNotes ?? null,
          requestId: params.requestId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType,
        category: "DOCTOR_VERIFICATION",
        severity:
          action === "SUSPEND" || action === "REVOKE" ? "WARNING" : "INFO",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "doctor_application",
        targetId: app.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          doctorUserId: app.userId,
          previousStatus: app.verificationStatus,
          newStatus: nextStatus,
          authority: app.registrationAuthority,
        },
      });

      return updated;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

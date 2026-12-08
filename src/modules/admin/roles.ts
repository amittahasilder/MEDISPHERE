import "server-only";
import {
  Prisma,
  type PlatformAdminRole,
  type PrismaClient,
} from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import {
  ASSIGNABLE_PLATFORM_ROLES,
  PLATFORM_PERMISSIONS,
} from "@/platform/authz";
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

const assignPlatformRoleSchema = z.object({
  targetUserId: z.string().uuid(),
  role: z.enum(ASSIGNABLE_PLATFORM_ROLES),
  reason: z.string().trim().min(3).max(500),
});

const revokePlatformRoleSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export async function listPlatformRoleUsers(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.PLATFORM_ROLES_READ,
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
      const assignments = await tx.platformRoleAssignment.findMany({
        where: { revokedAt: null },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              accountStatus: true,
              emailVerified: true,
              twoFactorEnabled: true,
              mfaEnforced: true,
              platformRole: true,
            },
          },
          grantedBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      const privilegedUsers = await tx.user.findMany({
        where: {
          platformRole: { not: "NONE" },
        },
        select: {
          id: true,
          name: true,
          email: true,
          platformRole: true,
          accountStatus: true,
          twoFactorEnabled: true,
          mfaEnforced: true,
        },
        orderBy: { updatedAt: "desc" },
      });

      return { assignments, privilegedUsers };
    },
  );
}

/**
 * Grants an explicit platform administrative role (`SUPER_ADMIN`, `COMPLIANCE_ADMIN`,
 * `FINANCE_ADMIN`, `SUPPORT_AGENT`, `CONTENT_MODERATOR`) to another active,
 * email-verified user. Enforces `SUPER_ADMIN` permission + MFA + recent auth,
 * blocks self-escalation, enforces `mfaEnforced = true`, and records immutable audit logs.
 */
export async function assignPlatformRoleToUser(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.PLATFORM_ROLES_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = assignPlatformRoleSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ??
        "Valid targetUserId, platform role, and reason are required.",
    );
  }

  const { targetUserId, role, reason } = parsed.data;
  if (targetUserId === params.actor.userId) {
    throw new AuthorizationError(
      "Administrators cannot escalate or modify their own platform roles.",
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
      const targetUser = await tx.user.findUnique({
        where: { id: targetUserId },
      });
      if (!targetUser) {
        throw new NotFoundError("Target user account was not found.");
      }
      if (targetUser.accountStatus !== "ACTIVE" || !targetUser.emailVerified) {
        throw new ConflictError(
          "Target user must be ACTIVE with a verified email before receiving a platform role.",
        );
      }

      const assignment = await tx.platformRoleAssignment.upsert({
        where: {
          userId_role: {
            userId: targetUserId,
            role,
          },
        },
        update: {
          revokedAt: null,
          grantedByUserId: params.actor.userId,
          reason,
        },
        create: {
          userId: targetUserId,
          role,
          grantedByUserId: params.actor.userId,
          reason,
        },
      });

      await tx.user.update({
        where: { id: targetUserId },
        data: {
          mfaEnforced: true,
          ...(targetUser.platformRole === "NONE" ? { platformRole: role } : {}),
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "PLATFORM_ROLE_ASSIGNED",
        category: "ADMINISTRATION",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "user_platform_role",
        targetId: targetUserId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          assignedRole: role,
          reason,
        },
      });

      return assignment;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function revokePlatformRoleFromUser(params: {
  readonly actor: VerifiedAuthActor;
  readonly assignmentId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.PLATFORM_ROLES_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = revokePlatformRoleSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError("A revocation reason is required.");
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const assignment = await tx.platformRoleAssignment.findUnique({
        where: { id: params.assignmentId },
      });
      if (!assignment || assignment.revokedAt !== null) {
        throw new NotFoundError("Active platform role assignment not found.");
      }

      if (assignment.userId === params.actor.userId) {
        throw new AuthorizationError(
          "Administrators cannot revoke their own platform role assignments.",
        );
      }

      if (
        assignment.role === "SUPER_ADMIN" ||
        assignment.role === "PLATFORM_ADMIN"
      ) {
        const remainingSuperAdmins = await tx.platformRoleAssignment.count({
          where: {
            revokedAt: null,
            role: { in: ["SUPER_ADMIN", "PLATFORM_ADMIN"] },
            id: { not: assignment.id },
          },
        });
        const legacySuperAdmins = await tx.user.count({
          where: {
            platformRole: { in: ["SUPER_ADMIN", "PLATFORM_ADMIN"] },
            accountStatus: "ACTIVE",
            id: { not: assignment.userId },
          },
        });
        if (remainingSuperAdmins + legacySuperAdmins === 0) {
          throw new ConflictError(
            "Cannot revoke the final active super administrator.",
          );
        }
      }

      const now = new Date();
      await tx.platformRoleAssignment.update({
        where: { id: assignment.id },
        data: { revokedAt: now },
      });

      const remainingRoles = await tx.platformRoleAssignment.findMany({
        where: { userId: assignment.userId, revokedAt: null },
        orderBy: { createdAt: "asc" },
      });

      const nextPrimaryRole: PlatformAdminRole =
        remainingRoles[0]?.role ?? "NONE";

      await tx.user.update({
        where: { id: assignment.userId },
        data: {
          platformRole: nextPrimaryRole,
          ...(nextPrimaryRole === "NONE" ? { mfaEnforced: false } : {}),
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "PLATFORM_ROLE_REVOKED",
        category: "ADMINISTRATION",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "user_platform_role",
        targetId: assignment.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          revokedRole: assignment.role,
          reason: parsed.data.reason,
        },
      });

      return { revoked: true, assignmentId: assignment.id };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function listSecurityAuditOverview(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.PLATFORM_SECURITY_AUDIT_READ,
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
      const [auditEvents, securityEvents] = await Promise.all([
        tx.auditEvent.findMany({
          orderBy: { occurredAt: "desc" },
          take: 80,
        }),
        tx.securityEvent.findMany({
          orderBy: { occurredAt: "desc" },
          take: 80,
        }),
      ]);
      return { auditEvents, securityEvents };
    },
  );
}

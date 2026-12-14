import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { evaluateStaffSeatCapacityInTx } from "@/modules/subscriptions";
import {
  ORGANIZATION_PERMISSIONS,
  canAssignOrganizationRole,
  canManageOrganizationMember,
  isReservedFutureOrganizationRole,
} from "@/platform/authz";
import {
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import { transferOwnershipSchema, updateMemberSchema } from "./validation";

export async function listOrganizationMembers(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_READ,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const members = await tx.organizationMember.findMany({
        where: {
          organizationId: orgContext.organizationId,
          ...(orgContext.assignedBranchId
            ? { assignedBranchId: orgContext.assignedBranchId }
            : {}),
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              accountStatus: true,
              twoFactorEnabled: true,
            },
          },
          assignedBranch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
        },
        orderBy: [{ status: "asc" }, { joinedAt: "asc" }],
      });

      return {
        organizationId: orgContext.organizationId,
        organizationName: orgContext.organizationName,
        actorRole: orgContext.role,
        members,
      };
    },
  );
}

export async function updateOrganizationMember(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly memberId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = updateMemberSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid member update payload.",
    );
  }

  const data = parsed.data;
  if (
    data.role === undefined &&
    data.status === undefined &&
    data.assignedBranchId === undefined
  ) {
    throw new ValidationError("No member changes were provided.");
  }

  if (data.role !== undefined && isReservedFutureOrganizationRole(data.role)) {
    throw new AuthorizationError(
      `Role ${data.role} is a reserved future role with zero operational privileges and cannot be assigned yet.`,
    );
  }

  if (data.role === "ORG_OWNER") {
    throw new AuthorizationError(
      "ORG_OWNER cannot be assigned through role editing. Use the dedicated MFA ownership transfer workflow.",
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_MEMBERS_MANAGE,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requireRecentAuth: data.role !== undefined || data.status === "REMOVED",
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
      transactionOptions: {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    },
    async (tx, orgContext) => {
      const target = await tx.organizationMember.findFirst({
        where: {
          id: params.memberId,
          organizationId: orgContext.organizationId,
        },
      });
      if (!target) {
        throw new NotFoundError("Organization member was not found.");
      }

      if (target.userId === params.actor.userId) {
        throw new AuthorizationError(
          "You cannot modify your own organization role or membership status.",
        );
      }

      if (
        orgContext.assignedBranchId !== null &&
        target.assignedBranchId !== orgContext.assignedBranchId
      ) {
        throw new AuthorizationError(
          "Cannot manage members outside your assigned branch.",
        );
      }

      // Guard final active owner preservation & hierarchy checks
      if (target.role === "ORG_OWNER") {
        throw new ConflictError(
          "An organization owner cannot be demoted, suspended, or removed directly. Transfer ownership first.",
        );
      }

      if (!canManageOrganizationMember(orgContext.role, target.role)) {
        throw new AuthorizationError(
          "You do not have sufficient hierarchy rank to modify this member.",
        );
      }

      if (
        data.role !== undefined &&
        !canAssignOrganizationRole(orgContext.role, data.role)
      ) {
        throw new AuthorizationError(
          "You are not authorized to assign the requested organization role.",
        );
      }

      if (data.assignedBranchId) {
        if (
          orgContext.assignedBranchId !== null &&
          data.assignedBranchId !== orgContext.assignedBranchId
        ) {
          throw new AuthorizationError(
            "Cannot assign a member to a different branch.",
          );
        }
        const branch = await tx.organizationBranch.findFirst({
          where: {
            id: data.assignedBranchId,
            organizationId: orgContext.organizationId,
            isActive: true,
          },
        });
        if (!branch) {
          throw new NotFoundError(
            "Selected branch was not found or is inactive.",
          );
        }
      }

      const now = new Date();
      if (target.status === "REMOVED" && data.status === "ACTIVE") {
        await tx.$queryRaw`
          SELECT id FROM public.organizations WHERE id = ${orgContext.organizationId}::uuid FOR UPDATE
        `;
        const activeMembersCount = await tx.organizationMember.count({
          where: {
            organizationId: orgContext.organizationId,
            status: { in: ["ACTIVE", "SUSPENDED"] },
          },
        });
        const seatCheck = await evaluateStaffSeatCapacityInTx(tx, {
          organizationId: orgContext.organizationId,
          tenantId: orgContext.tenantId,
          currentOccupiedSeats: activeMembersCount,
          actorUserId: params.actor.userId,
          requestId: params.requestId,
          now,
        });
        if (!seatCheck.allowed) {
          throw new ConflictError(seatCheck.reason);
        }
      }

      const updated = await tx.organizationMember.update({
        where: { id: target.id },
        data: {
          ...(data.role !== undefined ? { role: data.role } : {}),
          ...(data.assignedBranchId !== undefined
            ? { assignedBranchId: data.assignedBranchId }
            : {}),
          ...(data.status === "SUSPENDED"
            ? { status: "SUSPENDED", suspendedAt: now }
            : {}),
          ...(data.status === "REMOVED"
            ? { status: "REMOVED", removedAt: now }
            : {}),
          ...(data.status === "ACTIVE"
            ? { status: "ACTIVE", suspendedAt: null, removedAt: null }
            : {}),
        },
      });

      if (data.role !== undefined) {
        await tx.organizationMemberRole.deleteMany({
          where: { organizationMemberId: target.id },
        });
        await tx.organizationMemberRole.create({
          data: {
            organizationMemberId: target.id,
            tenantId: orgContext.tenantId,
            role: data.role,
            assignedByUserId: params.actor.userId,
          },
        });
      }

      if (data.status === "SUSPENDED" || data.status === "REMOVED") {
        await tx.session.updateMany({
          where: {
            userId: target.userId,
            activeOrganizationId: orgContext.organizationId,
          },
          data: {
            activeOrganizationId: null,
            activeBranchId: null,
          },
        });
      }

      const eventType =
        data.status === "REMOVED"
          ? "ORG_MEMBER_REMOVED"
          : data.status === "SUSPENDED"
            ? "ORG_MEMBER_SUSPENDED"
            : data.status === "ACTIVE"
              ? "ORG_MEMBER_REACTIVATED"
              : "ORG_MEMBER_ROLE_CHANGED";

      await writeSecurityAuditInTransaction(tx, {
        eventType,
        category: "ADMINISTRATION",
        severity: data.status === "REMOVED" ? "WARNING" : "INFO",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_member",
        targetId: updated.id,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          targetUserId: target.userId,
          previousRole: target.role,
          newRole: updated.role,
          previousStatus: target.status,
          newStatus: updated.status,
        },
      });

      return updated;
    },
  );
}

/**
 * Transactional, MFA + recent-auth enforced organization ownership transfer.
 * Atomically promotes target ACTIVE member to `ORG_OWNER` and demotes current
 * `ORG_OWNER` to `ORG_ADMIN` inside a Serializable tenant transaction.
 */
export async function transferOrganizationOwnership(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = transferOwnershipSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError("Valid targetMemberId UUID is required.");
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_OWNERSHIP_TRANSFER,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requireMfa: true,
      requireRecentAuth: true,
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
      transactionOptions: {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    },
    async (tx, orgContext) => {
      if (orgContext.role !== "ORG_OWNER") {
        throw new AuthorizationError(
          "Only an active organization owner may transfer organization ownership.",
        );
      }

      const targetMember = await tx.organizationMember.findFirst({
        where: {
          id: parsed.data.targetMemberId,
          organizationId: orgContext.organizationId,
          status: "ACTIVE",
        },
      });
      if (!targetMember) {
        throw new NotFoundError(
          "Target active organization member was not found.",
        );
      }

      if (targetMember.userId === params.actor.userId) {
        throw new ConflictError(
          "Cannot transfer organization ownership to yourself.",
        );
      }

      await tx.organizationMember.update({
        where: { id: targetMember.id },
        data: { role: "ORG_OWNER", assignedBranchId: null },
      });
      await tx.organizationMemberRole.deleteMany({
        where: { organizationMemberId: targetMember.id },
      });
      await tx.organizationMemberRole.create({
        data: {
          organizationMemberId: targetMember.id,
          tenantId: orgContext.tenantId,
          role: "ORG_OWNER",
          assignedByUserId: params.actor.userId,
        },
      });

      await tx.organizationMember.update({
        where: { id: orgContext.memberId },
        data: { role: "ORG_ADMIN" },
      });
      await tx.organizationMemberRole.deleteMany({
        where: { organizationMemberId: orgContext.memberId },
      });
      await tx.organizationMemberRole.create({
        data: {
          organizationMemberId: orgContext.memberId,
          tenantId: orgContext.tenantId,
          role: "ORG_ADMIN",
          assignedByUserId: params.actor.userId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_OWNERSHIP_TRANSFERRED",
        category: "ADMINISTRATION",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_ownership",
        targetId: orgContext.organizationId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          previousOwnerUserId: params.actor.userId,
          newOwnerUserId: targetMember.userId,
          newOwnerMemberId: targetMember.id,
        },
      });

      return {
        organizationId: orgContext.organizationId,
        previousOwnerMemberId: orgContext.memberId,
        newOwnerMemberId: targetMember.id,
        newOwnerUserId: targetMember.userId,
      };
    },
  );
}

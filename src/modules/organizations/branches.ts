import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { evaluateBranchCapacityInTx } from "@/modules/subscriptions";
import { ORGANIZATION_PERMISSIONS } from "@/platform/authz";
import {
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
} from "@/platform/errors";
import { createBranchSchema, updateBranchSchema } from "./validation";

export async function listOrganizationBranches(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_READ,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const branches = await tx.organizationBranch.findMany({
        where: {
          organizationId: orgContext.organizationId,
          ...(orgContext.assignedBranchId
            ? { id: orgContext.assignedBranchId }
            : {}),
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      });
      return {
        organizationId: orgContext.organizationId,
        organizationName: orgContext.organizationName,
        assignedBranchId: orgContext.assignedBranchId,
        branches,
      };
    },
  );
}

export async function createOrganizationBranch(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = createBranchSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid branch details.",
    );
  }

  const prisma = params.prisma ?? getPrismaClient();

  try {
    return await withVerifiedOrganizationTransaction(
      params.actor,
      ORGANIZATION_PERMISSIONS.ORG_BRANCHES_MANAGE,
      {
        ...(params.organizationId !== undefined
          ? { organizationId: params.organizationId }
          : {}),
        requestId: params.requestId,
        prisma,
        transactionOptions: {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      },
      async (tx, orgContext) => {
        // Lock organization row to serialize concurrent branch additions against plan caps
        await tx.$queryRaw`
          SELECT id FROM public.organizations WHERE id = ${orgContext.organizationId}::uuid FOR UPDATE
        `;

        const existing = await tx.organizationBranch.findUnique({
          where: {
            organizationId_code: {
              organizationId: orgContext.organizationId,
              code: parsed.data.code,
            },
          },
        });
        if (existing) {
          throw new ConflictError(
            `Branch code "${parsed.data.code}" already exists in this organization.`,
          );
        }

        const activeBranchCount = await tx.organizationBranch.count({
          where: {
            organizationId: orgContext.organizationId,
            isActive: true,
          },
        });

        const capacity = await evaluateBranchCapacityInTx(tx, {
          organizationId: orgContext.organizationId,
          tenantId: orgContext.tenantId,
          currentActiveBranches: activeBranchCount,
          actorUserId: params.actor.userId,
          requestId: params.requestId,
        });
        if (!capacity.allowed) {
          throw new ConflictError(capacity.reason);
        }

        const branch = await tx.organizationBranch.create({
          data: {
            organizationId: orgContext.organizationId,
            tenantId: orgContext.tenantId,
            code: parsed.data.code,
            name: parsed.data.name,
            address: parsed.data.address ?? null,
            phone: parsed.data.phone ?? null,
            isPrimary: false,
            isActive: true,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_BRANCH_CREATED",
          category: "ADMINISTRATION",
          severity: "INFO",
          userId: params.actor.userId,
          tenantId: orgContext.tenantId,
          targetType: "organization_branch",
          targetId: branch.id,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: params.requestId,
          ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
          ...(params.userAgent !== undefined
            ? { userAgent: params.userAgent }
            : {}),
          metadata: {
            code: branch.code,
            organizationId: orgContext.organizationId,
          },
        });

        return branch;
      },
    );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError(
        "Concurrent branch creation conflict; please retry.",
      );
    }
    throw error;
  }
}

export async function updateOrganizationBranch(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly branchId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = updateBranchSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid branch update payload.",
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_BRANCHES_MANAGE,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      targetBranchId: params.branchId,
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const branch = await tx.organizationBranch.findFirst({
        where: {
          id: params.branchId,
          organizationId: orgContext.organizationId,
        },
      });
      if (!branch) {
        throw new NotFoundError("Organization branch was not found.");
      }

      if (branch.isPrimary && parsed.data.isActive === false) {
        throw new ConflictError(
          "The primary organization branch cannot be deactivated.",
        );
      }

      const updated = await tx.organizationBranch.update({
        where: { id: branch.id },
        data: {
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.address !== undefined
            ? { address: parsed.data.address }
            : {}),
          ...(parsed.data.phone !== undefined
            ? { phone: parsed.data.phone }
            : {}),
          ...(parsed.data.isActive !== undefined
            ? { isActive: parsed.data.isActive }
            : {}),
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_BRANCH_UPDATED",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_branch",
        targetId: updated.id,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          code: updated.code,
          isActive: updated.isActive,
        },
      });

      return updated;
    },
  );
}

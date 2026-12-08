import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { resolveVerifiedOrganizationContext } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withSelfMembershipLookupTransaction } from "@/platform/db/tenant-context";
import { AuthorizationError, NotFoundError } from "@/platform/errors";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { workspaceSwitchSchema } from "./validation";

export interface AuthorizedWorkspaceSummary {
  readonly organizationId: string;
  readonly tenantId: string;
  readonly slug: string;
  readonly name: string;
  readonly type: string;
  readonly role: string;
  readonly assignedBranchId: string | null;
  readonly isActiveWorkspace: boolean;
  readonly branches: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly isPrimary: boolean;
    readonly isActive: boolean;
  }[];
}

export interface WorkspaceOverviewResult {
  readonly activeOrganizationId: string | null;
  readonly activeBranchId: string | null;
  readonly personalMode: "PATIENT_DOCTOR_PERSONAL";
  readonly authorizedOrganizations: readonly AuthorizedWorkspaceSummary[];
}

/**
 * Lists strictly live-DB-verified active organization memberships and active
 * organizations for the authenticated actor (`SELF_MEMBERSHIP_LOOKUP` RLS scope).
 * Pending, suspended, or removed memberships and non-ACTIVE organizations are excluded.
 */
export async function listAuthorizedWorkspaces(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<WorkspaceOverviewResult> {
  const prisma = params.prisma ?? getPrismaClient();

  const memberships = await withSelfMembershipLookupTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      requestId: params.requestId,
    },
    async (tx) =>
      tx.organizationMember.findMany({
        where: {
          userId: params.actor.userId,
          status: "ACTIVE",
          organization: {
            status: "ACTIVE",
          },
        },
        include: {
          organization: {
            include: {
              branches: {
                where: { isActive: true },
                orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
              },
            },
          },
        },
        orderBy: { joinedAt: "asc" },
      }),
  );

  const authorizedOrganizations: AuthorizedWorkspaceSummary[] = memberships.map(
    (membership) => {
      const visibleBranches = membership.assignedBranchId
        ? membership.organization.branches.filter(
            (b) => b.id === membership.assignedBranchId,
          )
        : membership.organization.branches;

      return Object.freeze({
        organizationId: membership.organizationId,
        tenantId: membership.tenantId,
        slug: membership.organization.slug,
        name: membership.organization.name,
        type: membership.organization.type,
        role: membership.role,
        assignedBranchId: membership.assignedBranchId,
        isActiveWorkspace:
          params.actor.activeOrganizationId === membership.organizationId,
        branches: Object.freeze(
          visibleBranches.map((b) =>
            Object.freeze({
              id: b.id,
              code: b.code,
              name: b.name,
              isPrimary: b.isPrimary,
              isActive: b.isActive,
            }),
          ),
        ),
      });
    },
  );

  return Object.freeze({
    activeOrganizationId: params.actor.activeOrganizationId,
    activeBranchId: params.actor.activeBranchId,
    personalMode: "PATIENT_DOCTOR_PERSONAL",
    authorizedOrganizations: Object.freeze(authorizedOrganizations),
  });
}

/**
 * Switches the actor's database-backed `Session.activeOrganizationId` and
 * `Session.activeBranchId`.
 *
 * Security Invariants:
 * - Stored `activeOrganizationId` is treated ONLY as a workspace selection, never as
 *   standalone authorization.
 * - Switching into any organization revalidates live membership (`ACTIVE`), active
 *   organization status (`ACTIVE`), and branch permissions before updating `sessions`.
 * - Passing `organizationId: null` cleanly returns to the personal workspace.
 */
export async function switchActiveWorkspace(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}): Promise<{
  readonly activeOrganizationId: string | null;
  readonly activeBranchId: string | null;
}> {
  const parsed = workspaceSwitchSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new AuthorizationError("Invalid workspace switch selection.");
  }

  const prisma = params.prisma ?? getPrismaClient();
  const { organizationId, branchId } = parsed.data;

  if (organizationId === null) {
    if (branchId) {
      throw new AuthorizationError(
        "Cannot select an organization branch without an active organization.",
      );
    }

    await prisma.session.updateMany({
      where: {
        id: params.actor.sessionId,
        userId: params.actor.userId,
        revokedAt: null,
      },
      data: {
        activeOrganizationId: null,
        activeBranchId: null,
      },
    });

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        SELECT
          set_config('app.actor_user_id', ${params.actor.userId}, true),
          set_config('app.organization_id', '', true),
          set_config('app.actor_scope', 'SYSTEM', true),
          set_config('app.request_id', ${params.requestId}, true)
      `;
      await writeSecurityAuditInTransaction(tx, {
        eventType: "WORKSPACE_SWITCHED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "session_workspace",
        targetId: "personal",
        actorScope: "PATIENT",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          mode: "PERSONAL",
        },
      });
    });

    return {
      activeOrganizationId: null,
      activeBranchId: null,
    };
  }

  const verifiedContext = await resolveVerifiedOrganizationContext(
    params.actor,
    {
      organizationId,
      requestId: params.requestId,
      prisma,
    },
  );

  let resolvedBranchId: string | null = verifiedContext.assignedBranchId;

  if (branchId !== undefined && branchId !== null) {
    if (
      verifiedContext.assignedBranchId !== null &&
      verifiedContext.assignedBranchId !== branchId
    ) {
      throw new AuthorizationError(
        "You cannot switch to a branch outside your assigned organization branch.",
      );
    }

    const branch = await withSelfMembershipLookupTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        requestId: params.requestId,
      },
      async (tx) =>
        tx.organizationBranch.findFirst({
          where: {
            id: branchId,
            organizationId: verifiedContext.organizationId,
            isActive: true,
          },
        }),
    );

    if (!branch) {
      throw new NotFoundError(
        "The selected organization branch was not found or is inactive.",
      );
    }
    resolvedBranchId = branch.id;
  }

  await prisma.session.updateMany({
    where: {
      id: params.actor.sessionId,
      userId: params.actor.userId,
      revokedAt: null,
    },
    data: {
      activeOrganizationId: verifiedContext.organizationId,
      activeBranchId: resolvedBranchId,
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT
        set_config('app.actor_user_id', ${params.actor.userId}, true),
        set_config('app.organization_id', ${verifiedContext.tenantId}, true),
        set_config('app.actor_scope', 'ORGANIZATION_MEMBER', true),
        set_config('app.request_id', ${params.requestId}, true)
    `;
    await writeSecurityAuditInTransaction(tx, {
      eventType: "WORKSPACE_SWITCHED",
      category: "AUTHORIZATION",
      severity: "INFO",
      userId: params.actor.userId,
      tenantId: verifiedContext.tenantId,
      targetType: "organization_workspace",
      targetId: verifiedContext.organizationId,
      actorScope: "ORGANIZATION_MEMBER",
      requestId: params.requestId,
      ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
      ...(params.userAgent !== undefined ? { userAgent: params.userAgent } : {}),
      metadata: {
        mode: "ORGANIZATION",
        role: verifiedContext.role,
        branchId: resolvedBranchId ?? "all",
      },
    });
  });

  return {
    activeOrganizationId: verifiedContext.organizationId,
    activeBranchId: resolvedBranchId,
  };
}

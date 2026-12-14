import "server-only";
import crypto from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import {
  recordAuthSecurityEvent,
  writeSecurityAuditInTransaction,
} from "@/modules/auth";
import { evaluateStaffSeatCapacityInTx } from "@/modules/subscriptions";
import {
  ORGANIZATION_PERMISSIONS,
  canAssignOrganizationRole,
  isReservedFutureOrganizationRole,
} from "@/platform/authz";
import {
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withSelfInvitationLookupTransaction,
} from "@/platform/db/tenant-context";
import {
  buildOrganizationInvitationEmail,
  sendPlatformEmail,
} from "@/platform/email";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
} from "@/platform/errors";
import {
  createInvitationSchema,
  invitationTokenSchema,
} from "./validation";

const INVITATION_EXPIRY_HOURS = 72;

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateInvitationTokenPair(): {
  readonly rawToken: string;
  readonly tokenHash: string;
} {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return {
    rawToken,
    tokenHash: hashInvitationToken(rawToken),
  };
}

export async function listOrganizationInvitations(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_READ,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const invitations = await tx.organizationInvitation.findMany({
        where: {
          organizationId: orgContext.organizationId,
          ...(orgContext.assignedBranchId
            ? { assignedBranchId: orgContext.assignedBranchId }
            : {}),
        },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          assignedBranchId: true,
          status: true,
          expiresAt: true,
          acceptedAt: true,
          rejectedAt: true,
          revokedAt: true,
          createdAt: true,
          assignedBranch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          invitedBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });

      return {
        organizationId: orgContext.organizationId,
        organizationName: orgContext.organizationName,
        invitations,
      };
    },
  );
}

export async function listMyPendingInvitations(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const now = new Date();

  return withSelfInvitationLookupTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorEmail: params.actor.email,
      requestId: params.requestId,
    },
    async (tx) =>
      tx.organizationInvitation.findMany({
        where: {
          status: "PENDING",
          expiresAt: { gt: now },
        },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          expiresAt: true,
          createdAt: true,
          organization: {
            select: {
              id: true,
              name: true,
              slug: true,
              type: true,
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
        orderBy: { createdAt: "desc" },
      }),
  );
}

/**
 * Creates a cryptographically random 32-byte single-use expiring staff invitation,
 * stores ONLY its SHA-256 `tokenHash`, checks prepared commercial seat capacity hooks,
 * and dispatches email through `sendPlatformEmail` (local_test mailbox when unconfigured).
 * Never logs or returns the plaintext token via HTTP APIs.
 */
export async function createOrganizationInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = createInvitationSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid invitation payload.",
    );
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const targetRole = parsed.data.role;

  if (isReservedFutureOrganizationRole(targetRole)) {
    throw new AuthorizationError(
      `Role ${targetRole} is reserved and inactive in this release.`,
    );
  }
  if (targetRole === "ORG_OWNER") {
    throw new AuthorizationError(
      "ORG_OWNER cannot be granted through staff invitations.",
    );
  }

  const prisma = params.prisma ?? getPrismaClient();
  const { rawToken, tokenHash } = generateInvitationTokenPair();
  const expiresAt = new Date(
    Date.now() + INVITATION_EXPIRY_HOURS * 60 * 60 * 1000,
  );

  const txResult = await withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_MANAGE,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      ...(parsed.data.assignedBranchId
        ? { targetBranchId: parsed.data.assignedBranchId }
        : {}),
      requestId: params.requestId,
      prisma,
      transactionOptions: {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    },
    async (tx, orgContext) => {
      if (!canAssignOrganizationRole(orgContext.role, targetRole)) {
        throw new AuthorizationError(
          "Your organization role is not permitted to invite this role.",
        );
      }

      const resolvedBranchId =
        orgContext.assignedBranchId ?? parsed.data.assignedBranchId ?? null;
      let branchName: string | null = null;

      if (resolvedBranchId) {
        const branch = await tx.organizationBranch.findFirst({
          where: {
            id: resolvedBranchId,
            organizationId: orgContext.organizationId,
            isActive: true,
          },
        });
        if (!branch) {
          throw new NotFoundError(
            "Target organization branch was not found or is inactive.",
          );
        }
        branchName = branch.name;
      }

      const existingActiveMember = await tx.organizationMember.findFirst({
        where: {
          organizationId: orgContext.organizationId,
          status: { in: ["ACTIVE", "SUSPENDED"] },
          user: {
            email: { equals: normalizedEmail, mode: "insensitive" },
          },
        },
      });
      if (existingActiveMember) {
        throw new ConflictError(
          "A user with this email already belongs to the organization.",
        );
      }

      const now = new Date();
      // Expire any stale PENDING invitation for this email cleanly before creating a new one
      await tx.organizationInvitation.updateMany({
        where: {
          organizationId: orgContext.organizationId,
          email: normalizedEmail,
          status: "PENDING",
          expiresAt: { lte: now },
        },
        data: { status: "EXPIRED" },
      });

      const activePending = await tx.organizationInvitation.findFirst({
        where: {
          organizationId: orgContext.organizationId,
          email: normalizedEmail,
          status: "PENDING",
        },
      });
      if (activePending) {
        throw new ConflictError(
          "An active pending invitation already exists for this email address.",
        );
      }

      await tx.$queryRaw`
        SELECT id FROM public.organizations WHERE id = ${orgContext.organizationId}::uuid FOR UPDATE
      `;

      const [activeMembersCount, pendingInvitesCount] = await Promise.all([
        tx.organizationMember.count({
          where: {
            organizationId: orgContext.organizationId,
            status: { in: ["ACTIVE", "SUSPENDED"] },
          },
        }),
        tx.organizationInvitation.count({
          where: {
            organizationId: orgContext.organizationId,
            status: "PENDING",
            expiresAt: { gt: now },
          },
        }),
      ]);

      const seatCheck = await evaluateStaffSeatCapacityInTx(tx, {
        organizationId: orgContext.organizationId,
        tenantId: orgContext.tenantId,
        currentOccupiedSeats: activeMembersCount + pendingInvitesCount,
        actorUserId: params.actor.userId,
        requestId: params.requestId,
        now,
      });
      if (!seatCheck.allowed) {
        throw new ConflictError(seatCheck.reason);
      }

      const invitation = await tx.organizationInvitation.create({
        data: {
          organizationId: orgContext.organizationId,
          tenantId: orgContext.tenantId,
          email: normalizedEmail,
          role: targetRole,
          assignedBranchId: resolvedBranchId,
          tokenHash,
          status: "PENDING",
          invitedByUserId: params.actor.userId,
          expiresAt,
        },
        select: {
          id: true,
          organizationId: true,
          tenantId: true,
          email: true,
          role: true,
          assignedBranchId: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_MEMBER_INVITED",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_invitation",
        targetId: invitation.id,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          invitedRole: targetRole,
          branchId: resolvedBranchId ?? "all",
        },
      });

      return {
        invitation,
        organizationName: orgContext.organizationName,
        branchName,
      };
    },
  );

  const serverEnv = getServerEnv();
  const appOrigin = serverEnv.APP_URL;
  const inviteUrl = `${appOrigin}/organization/invitations?token=${encodeURIComponent(rawToken)}`;

  await sendPlatformEmail(
    buildOrganizationInvitationEmail({
      to: normalizedEmail,
      organizationName: txResult.organizationName,
      role: targetRole,
      branchName: txResult.branchName,
      inviteUrl,
      token: rawToken,
      expiresAtIso: expiresAt.toISOString(),
    }),
    serverEnv,
  );

  return txResult.invitation;
}

/**
 * Accepts a single-use expiring invitation token bound strictly to the authenticated
 * user's verified email identity. Uses an atomic conditional `UPDATE ... WHERE`
 * inside `SELF_INVITATION_LOOKUP` + `Serializable` isolation so replay attacks,
 * expired tokens, mismatched emails, and concurrent `Promise.all` acceptances are
 * deterministically blocked.
 */
export async function acceptOrganizationInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = invitationTokenSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError("Valid invitation token is required.");
  }

  const tokenHash = hashInvitationToken(parsed.data.token);
  const prisma = params.prisma ?? getPrismaClient();
  const actorEmail = params.actor.email.trim().toLowerCase();

  let accepted: {
    invitationId: string;
    organizationId: string;
    organizationName: string;
    organizationSlug: string;
    tenantId: string;
    memberId: string;
    role: string;
    assignedBranchId: string | null;
  };
  try {
    // 1. Validate invitation ownership via SELF_INVITATION_LOOKUP RLS first
    const lookup = await withSelfInvitationLookupTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorEmail,
        requestId: params.requestId,
      },
      async (tx) => {
        const candidate = await tx.organizationInvitation.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            organizationId: true,
            tenantId: true,
            email: true,
            status: true,
            expiresAt: true,
          },
        });
        if (
          !candidate ||
          candidate.status !== "PENDING" ||
          candidate.expiresAt.getTime() <= Date.now() ||
          candidate.email.toLowerCase() !== actorEmail
        ) {
          throw new AuthorizationError(
            "This invitation is invalid, expired, already used, revoked, or belongs to a different verified email.",
          );
        }
        return candidate;
      },
    );

    // 2. Atomically lock organization, enforce live enterprise seat capacity, and activate membership
    accepted = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.organizations WHERE id = ${lookup.organizationId}::uuid FOR UPDATE
      `;

      const updatedRows = await tx.$queryRaw<
        Array<{
          id: string;
          organization_id: string;
          tenant_id: string;
          role: string;
          assigned_branch_id: string | null;
          invited_by_user_id: string;
        }>
      >`
        UPDATE public.organization_invitations
        SET
          status = 'ACCEPTED'::"OrganizationInvitationStatus",
          accepted_by_user_id = ${params.actor.userId}::uuid,
          accepted_at = NOW(),
          updated_at = NOW()
        WHERE token_hash = ${tokenHash}
          AND status = 'PENDING'::"OrganizationInvitationStatus"
          AND expires_at > NOW()
          AND lower(email) = lower(${actorEmail})
        RETURNING
          id::text,
          organization_id::text,
          tenant_id::text,
          role::text,
          assigned_branch_id::text,
          invited_by_user_id::text
      `;

      const row = updatedRows[0];
      if (!row) {
        throw new AuthorizationError(
          "This invitation is invalid, expired, already used, revoked, or belongs to a different verified email.",
        );
      }

      if (isReservedFutureOrganizationRole(row.role) || row.role === "ORG_OWNER") {
        throw new AuthorizationError(
          "This invitation specifies a role that cannot be accepted directly.",
        );
      }

      const org = await tx.organization.findUnique({
        where: { id: row.organization_id },
        select: { status: true, name: true, slug: true },
      });
      if (!org || org.status !== "ACTIVE") {
        throw new ConflictError(
          "This organization is not currently active.",
        );
      }

      const existingMembership = await tx.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: row.organization_id,
            userId: params.actor.userId,
          },
        },
      });
      if (existingMembership && existingMembership.status !== "REMOVED") {
        throw new ConflictError(
          "You already hold a membership in this organization.",
        );
      }

      // Enforce enterprise seat activation capacity (blocks activation after downgrade/expiration)
      const activeMembersCount = await tx.organizationMember.count({
        where: {
          organizationId: row.organization_id,
          status: { in: ["ACTIVE", "SUSPENDED"] },
        },
      });
      const activationCapacity = await evaluateStaffSeatCapacityInTx(tx, {
        organizationId: row.organization_id,
        tenantId: row.tenant_id,
        currentOccupiedSeats: activeMembersCount,
        actorUserId: params.actor.userId,
        requestId: params.requestId,
      });
      if (!activationCapacity.allowed) {
        throw new ConflictError(activationCapacity.reason);
      }

      let member;
      if (existingMembership) {
        member = await tx.organizationMember.update({
          where: { id: existingMembership.id },
          data: {
            status: "ACTIVE",
            role: row.role as never,
            assignedBranchId: row.assigned_branch_id,
            invitedByUserId: row.invited_by_user_id,
            removedAt: null,
            suspendedAt: null,
          },
        });
      } else {
        member = await tx.organizationMember.create({
          data: {
            organizationId: row.organization_id,
            tenantId: row.tenant_id,
            userId: params.actor.userId,
            role: row.role as never,
            status: "ACTIVE",
            assignedBranchId: row.assigned_branch_id,
            invitedByUserId: row.invited_by_user_id,
          },
        });
      }

      await tx.organizationMemberRole.deleteMany({
        where: { organizationMemberId: member.id },
      });
      await tx.organizationMemberRole.create({
        data: {
          organizationMemberId: member.id,
          tenantId: row.tenant_id,
          role: row.role as never,
          assignedByUserId: row.invited_by_user_id,
        },
      });

      return {
        invitationId: row.id,
        organizationId: row.organization_id,
        organizationName: org.name,
        organizationSlug: org.slug,
        tenantId: row.tenant_id,
        memberId: member.id,
        role: row.role,
        assignedBranchId: row.assigned_branch_id,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError(
        "This invitation was accepted or modified concurrently.",
      );
    }
    throw error;
  }

  await recordAuthSecurityEvent({
    eventType: "ORG_INVITATION_ACCEPTED",
    category: "ADMINISTRATION",
    severity: "INFO",
    userId: params.actor.userId,
    tenantId: accepted.tenantId,
    targetType: "organization_invitation",
    targetId: accepted.invitationId,
    actorScope: "ORGANIZATION_MEMBER",
    requestId: params.requestId,
    ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
    ...(params.userAgent !== undefined ? { userAgent: params.userAgent } : {}),
    metadata: {
      organizationId: accepted.organizationId,
      role: accepted.role,
      memberId: accepted.memberId,
    },
    prisma,
  });

  return accepted;
}

export async function rejectOrganizationInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly invitationId: string;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const actorEmail = params.actor.email.trim().toLowerCase();

  const rejected = await withSelfInvitationLookupTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorEmail,
      requestId: params.requestId,
    },
    async (tx) => {
      const updated = await tx.$queryRaw<
        Array<{ id: string; organization_id: string; tenant_id: string }>
      >`
        UPDATE public.organization_invitations
        SET
          status = 'REJECTED'::"OrganizationInvitationStatus",
          rejected_at = NOW(),
          updated_at = NOW()
        WHERE id = ${params.invitationId}::uuid
          AND status = 'PENDING'::"OrganizationInvitationStatus"
          AND lower(email) = lower(${actorEmail})
        RETURNING id::text, organization_id::text, tenant_id::text
      `;
      if (!updated[0]) {
        throw new NotFoundError(
          "Pending invitation was not found for your verified email address.",
        );
      }
      return updated[0];
    },
  );

  await recordAuthSecurityEvent({
    eventType: "ORG_INVITATION_REJECTED",
    category: "ADMINISTRATION",
    severity: "INFO",
    userId: params.actor.userId,
    tenantId: rejected.tenant_id,
    targetType: "organization_invitation",
    targetId: rejected.id,
    actorScope: "PATIENT",
    requestId: params.requestId,
    ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
    ...(params.userAgent !== undefined ? { userAgent: params.userAgent } : {}),
    metadata: {
      organizationId: rejected.organization_id,
    },
    prisma,
  });

  return { invitationId: rejected.id, status: "REJECTED" as const };
}

export async function revokeOrganizationInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly invitationId: string;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_MANAGE,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    },
    async (tx, orgContext) => {
      const invite = await tx.organizationInvitation.findFirst({
        where: {
          id: params.invitationId,
          organizationId: orgContext.organizationId,
          status: "PENDING",
        },
      });
      if (!invite) {
        throw new NotFoundError("Pending invitation was not found.");
      }

      if (
        orgContext.assignedBranchId !== null &&
        invite.assignedBranchId !== orgContext.assignedBranchId
      ) {
        throw new AuthorizationError(
          "Cannot revoke invitations belonging to another branch.",
        );
      }

      const updated = await tx.organizationInvitation.update({
        where: { id: invite.id },
        data: {
          status: "REVOKED",
          revokedAt: new Date(),
        },
        select: {
          id: true,
          status: true,
          revokedAt: true,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_INVITATION_REVOKED",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_invitation",
        targetId: invite.id,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          role: invite.role,
        },
      });

      return updated;
    },
  );
}

export async function resendOrganizationInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string | null;
  readonly invitationId: string;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const { rawToken, tokenHash } = generateInvitationTokenPair();
  const expiresAt = new Date(
    Date.now() + INVITATION_EXPIRY_HOURS * 60 * 60 * 1000,
  );

  const txResult = await withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_INVITATIONS_MANAGE,
    {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
      transactionOptions: {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    },
    async (tx, orgContext) => {
      await tx.$queryRaw`
        SELECT id FROM public.organizations WHERE id = ${orgContext.organizationId}::uuid FOR UPDATE
      `;

      const invite = await tx.organizationInvitation.findFirst({
        where: {
          id: params.invitationId,
          organizationId: orgContext.organizationId,
          status: "PENDING",
        },
        include: {
          assignedBranch: { select: { name: true } },
        },
      });
      if (!invite) {
        throw new NotFoundError("Pending invitation was not found.");
      }

      const now = new Date();
      const [activeMembersCount, otherPendingCount] = await Promise.all([
        tx.organizationMember.count({
          where: {
            organizationId: orgContext.organizationId,
            status: { in: ["ACTIVE", "SUSPENDED"] },
          },
        }),
        tx.organizationInvitation.count({
          where: {
            organizationId: orgContext.organizationId,
            id: { not: invite.id },
            status: "PENDING",
            expiresAt: { gt: now },
          },
        }),
      ]);
      const resendSeatCheck = await evaluateStaffSeatCapacityInTx(tx, {
        organizationId: orgContext.organizationId,
        tenantId: orgContext.tenantId,
        currentOccupiedSeats: activeMembersCount + otherPendingCount,
        actorUserId: params.actor.userId,
        requestId: params.requestId,
        now,
      });
      if (!resendSeatCheck.allowed) {
        throw new ConflictError(resendSeatCheck.reason);
      }

      if (
        orgContext.assignedBranchId !== null &&
        invite.assignedBranchId !== orgContext.assignedBranchId
      ) {
        throw new AuthorizationError(
          "Cannot resend invitations belonging to another branch.",
        );
      }

      const updated = await tx.organizationInvitation.update({
        where: { id: invite.id },
        data: {
          tokenHash,
          expiresAt,
        },
        select: {
          id: true,
          email: true,
          role: true,
          expiresAt: true,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_INVITATION_RESENT",
        category: "ADMINISTRATION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: orgContext.tenantId,
        targetType: "organization_invitation",
        targetId: invite.id,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: params.requestId,
        ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          role: invite.role,
        },
      });

      return {
        invitation: updated,
        organizationName: orgContext.organizationName,
        branchName: invite.assignedBranch?.name ?? null,
      };
    },
  );

  const serverEnv = getServerEnv();
  const appOrigin = serverEnv.APP_URL;
  const inviteUrl = `${appOrigin}/organization/invitations?token=${encodeURIComponent(rawToken)}`;

  await sendPlatformEmail(
    buildOrganizationInvitationEmail({
      to: txResult.invitation.email,
      organizationName: txResult.organizationName,
      role: txResult.invitation.role,
      branchName: txResult.branchName,
      inviteUrl,
      token: rawToken,
      expiresAtIso: expiresAt.toISOString(),
    }),
    serverEnv,
  );

  return txResult.invitation;
}

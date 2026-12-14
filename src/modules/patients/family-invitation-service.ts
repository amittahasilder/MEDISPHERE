import "server-only";
import crypto from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  buildFamilyInvitationEmail,
  sendPlatformEmail,
} from "@/platform/email";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import { evaluateFamilyCapacityForOwnerInTx } from "./family-service";
import { requireActiveVerifiedPatientActor } from "./patient-authorization";

const FAMILY_INVITATION_EXPIRY_HOURS = 72;
const MAX_PENDING_INVITATIONS_PER_GROUP = 10;

const createFamilyInvitationSchema = z
  .object({
    familyGroupId: z.string().uuid(),
    invitedEmail: z.string().trim().email().max(320),
    // Explicitly disallow MINOR_MEMBER and FAMILY_OWNER via invitations
    invitedRole: z
      .enum(["ADULT_MEMBER", "SENIOR_MEMBER", "FAMILY_ADMIN"])
      .default("ADULT_MEMBER"),
  })
  .strict();

const familyInvitationTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(256),
  })
  .strict();

export function hashFamilyInvitationToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateFamilyInvitationTokenPair(): {
  readonly rawToken: string;
  readonly tokenHash: string;
} {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashFamilyInvitationToken(rawToken) };
}

/**
 * Creates a secure, single-use, verified-email-bound family invitation.
 * - Enforces commercial `PATIENT_FAMILY_WORKSPACE` capacity under row lock.
 * - Stores SHA-256 token hash only; never returns or logs raw token.
 * - Never creates independent minor accounts or grants guardian authority.
 */
export async function createFamilyInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = createFamilyInvitationSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const normalizedEmail = data.invitedEmail.toLowerCase();
  if (normalizedEmail === params.actor.email.toLowerCase()) {
    throw new ValidationError("You cannot invite your own email address.");
  }

  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();
  const env = getServerEnv();
  const { rawToken, tokenHash } = generateFamilyInvitationTokenPair();
  const expiresAt = new Date(
    now.getTime() + FAMILY_INVITATION_EXPIRY_HOURS * 3_600_000,
  );

  const created = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.family_groups WHERE id = ${data.familyGroupId}::uuid FOR UPDATE
      `;
      const group = await tx.familyGroup.findUnique({
        where: { id: data.familyGroupId },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can send family invitations.",
        );
      }
      if (group.status !== "ACTIVE") {
        throw new ConflictError("Cannot invite members to an archived family group.");
      }

      // Expire any stale pending invitations first
      await tx.familyInvitation.updateMany({
        where: {
          familyGroupId: group.id,
          status: "PENDING",
          expiresAt: { lte: now },
        },
        data: { status: "EXPIRED" },
      });

      const capacity = await evaluateFamilyCapacityForOwnerInTx(tx, {
        ownerUserId: group.ownerUserId,
        requestId: params.requestId,
        now,
      });

      if (!capacity.allowedMultiMember) {
        throw new AuthorizationError(
          "Active Patient Premium Family workspace entitlement is required to invite additional family members.",
        );
      }

      const [activeMembers, pendingInvites, duplicatePending, existingMember] =
        await Promise.all([
          tx.familyMember.count({
            where: { familyGroupId: group.id, status: "ACTIVE" },
          }),
          tx.familyInvitation.count({
            where: { familyGroupId: group.id, status: "PENDING" },
          }),
          tx.familyInvitation.findFirst({
            where: {
              familyGroupId: group.id,
              invitedEmail: normalizedEmail,
              status: "PENDING",
            },
            select: { id: true },
          }),
          tx.familyMember.findFirst({
            where: {
              familyGroupId: group.id,
              status: "ACTIVE",
              user: { email: normalizedEmail },
            },
            select: { id: true },
          }),
        ]);

      if (existingMember) {
        throw new ConflictError(
          "This user is already an active member of the family group.",
        );
      }
      if (duplicatePending) {
        throw new ConflictError(
          "A pending family invitation already exists for this email address.",
        );
      }
      if (pendingInvites >= MAX_PENDING_INVITATIONS_PER_GROUP) {
        throw new ConflictError(
          "Too many pending invitations for this family group.",
        );
      }
      if (activeMembers + pendingInvites >= capacity.maxMembers) {
        throw new ConflictError(
          `Family group capacity (${capacity.maxMembers} seats) has been reached.`,
        );
      }

      const invitation = await tx.familyInvitation.create({
        data: {
          familyGroupId: group.id,
          invitedEmail: normalizedEmail,
          invitedRole: data.invitedRole,
          tokenHash,
          status: "PENDING",
          expiresAt,
          invitedByUserId: params.actor.userId,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_invitation",
        targetId: invitation.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: {
          operation: "FAMILY_INVITATION_CREATED",
          familyGroupId: group.id,
          invitedRole: invitation.invitedRole,
        },
      });

      return { invitation, groupName: group.name };
    },
  );

  const inviteUrl = `${env.APP_URL}/account/family/invitations?token=${encodeURIComponent(rawToken)}`;
  await sendPlatformEmail(
    buildFamilyInvitationEmail({
      to: normalizedEmail,
      familyGroupName: created.groupName,
      role: created.invitation.invitedRole,
      inviteUrl,
      token: rawToken,
      expiresAtIso: expiresAt.toISOString(),
    }),
    env,
  );

  // Never expose rawToken or tokenHash in API/service return payloads
  return {
    id: created.invitation.id,
    familyGroupId: created.invitation.familyGroupId,
    invitedEmail: created.invitation.invitedEmail,
    invitedRole: created.invitation.invitedRole,
    status: created.invitation.status,
    expiresAt: created.invitation.expiresAt,
  };
}

export async function listAuthorizedFamilyInvitations(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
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
      if (params.familyGroupId) {
        if (!z.string().uuid().safeParse(params.familyGroupId).success) {
          throw new ValidationError("familyGroupId must be a valid UUID.");
        }
        const group = await tx.familyGroup.findUnique({
          where: { id: params.familyGroupId },
          select: { id: true, ownerUserId: true },
        });
        if (!group) {
          throw new NotFoundError("Family group was not found.");
        }
        if (group.ownerUserId !== params.actor.userId) {
          throw new AuthorizationError(
            "Only the family organizer can list group invitations.",
          );
        }

        return tx.familyInvitation.findMany({
          where: { familyGroupId: group.id },
          select: {
            id: true,
            familyGroupId: true,
            invitedEmail: true,
            invitedRole: true,
            status: true,
            expiresAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
        });
      }

      return tx.familyInvitation.findMany({
        where: {
          invitedEmail: params.actor.email.toLowerCase(),
          status: "PENDING",
        },
        select: {
          id: true,
          familyGroupId: true,
          invitedEmail: true,
          invitedRole: true,
          status: true,
          expiresAt: true,
          createdAt: true,
          familyGroup: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      });
    },
  );
}

/**
 * Atomic, single-use, verified-email-bound invitation acceptance.
 * Row-locks both `family_invitations` and `family_groups` to guarantee
 * replay rejection and concurrency-safe commercial seat enforcement.
 */
export async function acceptFamilyInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = familyInvitationTokenSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError("Valid invitation token is required.");
  }
  const tokenHash = hashFamilyInvitationToken(parsed.data.token);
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
      const lockedInv = await tx.$queryRaw<Array<{ id: string; family_group_id: string }>>`
        SELECT id::text, family_group_id::text
        FROM public.family_invitations
        WHERE token_hash = ${tokenHash}
        FOR UPDATE
      `;
      if (!lockedInv[0]) {
        throw new NotFoundError("Family invitation was not found or is invalid.");
      }

      await tx.$queryRaw`
        SELECT id FROM public.family_groups WHERE id = ${lockedInv[0].family_group_id}::uuid FOR UPDATE
      `;

      const invitation = await tx.familyInvitation.findUniqueOrThrow({
        where: { id: lockedInv[0].id },
        include: { familyGroup: true },
      });

      if (invitation.status !== "PENDING") {
        throw new ConflictError(
          `Family invitation cannot be accepted (status: ${invitation.status}).`,
        );
      }

      if (invitation.expiresAt.getTime() <= now.getTime()) {
        await tx.familyInvitation.update({
          where: { id: invitation.id },
          data: { status: "EXPIRED" },
        });
        throw new ConflictError("Family invitation has expired.");
      }

      if (
        invitation.invitedEmail.toLowerCase() !==
        params.actor.email.toLowerCase()
      ) {
        throw new AuthorizationError(
          "This family invitation is bound to a different verified email address.",
        );
      }

      if (invitation.familyGroup.status !== "ACTIVE") {
        throw new ConflictError("Target family group is no longer active.");
      }

      const capacity = await evaluateFamilyCapacityForOwnerInTx(tx, {
        ownerUserId: invitation.familyGroup.ownerUserId,
        requestId: params.requestId,
        now,
      });
      if (!capacity.allowedMultiMember) {
        throw new AuthorizationError(
          "Family organizer no longer holds an active family workspace entitlement.",
        );
      }

      const activeMembers = await tx.familyMember.count({
        where: { familyGroupId: invitation.familyGroupId, status: "ACTIVE" },
      });
      if (activeMembers >= capacity.maxMembers) {
        throw new ConflictError(
          `Family group capacity (${capacity.maxMembers} seats) is full.`,
        );
      }

      const duplicate = await tx.familyMember.findFirst({
        where: {
          familyGroupId: invitation.familyGroupId,
          userId: params.actor.userId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictError(
          "You are already an active member of this family group.",
        );
      }

      const ownPatient = await tx.patientProfile.findUnique({
        where: { userId: params.actor.userId },
        select: { id: true },
      });

      await tx.familyInvitation.update({
        where: { id: invitation.id },
        data: {
          status: "ACCEPTED",
          acceptedByUserId: params.actor.userId,
        },
      });

      const member = await tx.familyMember.create({
        data: {
          familyGroupId: invitation.familyGroupId,
          userId: params.actor.userId,
          patientId: ownPatient?.id ?? null,
          role: invitation.invitedRole,
          status: "ACTIVE",
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_invitation",
        targetId: invitation.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: {
          operation: "FAMILY_INVITATION_ACCEPTED",
          familyGroupId: invitation.familyGroupId,
          memberId: member.id,
        },
      });

      return {
        accepted: true as const,
        memberId: member.id,
        familyGroupId: invitation.familyGroupId,
        role: member.role,
        hasAutomaticMedicalAccess: false as const,
      };
    },
  );
}

export async function rejectFamilyInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly invitationId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.invitationId).success) {
    throw new ValidationError("invitationId must be a valid UUID.");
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
      const inv = await tx.familyInvitation.findUnique({
        where: { id: params.invitationId },
      });
      if (!inv) {
        throw new NotFoundError("Family invitation was not found.");
      }
      if (inv.invitedEmail.toLowerCase() !== params.actor.email.toLowerCase()) {
        throw new AuthorizationError(
          "You cannot reject an invitation addressed to another email.",
        );
      }
      if (inv.status !== "PENDING") {
        throw new ConflictError("Only pending invitations can be rejected.");
      }

      await tx.familyInvitation.update({
        where: { id: inv.id },
        data: { status: "REVOKED" },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_invitation",
        targetId: inv.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_INVITATION_REJECTED" },
      });

      return { rejected: true as const, invitationId: inv.id };
    },
  );
}

export async function revokeFamilyInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly invitationId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.invitationId).success) {
    throw new ValidationError("invitationId must be a valid UUID.");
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
      const inv = await tx.familyInvitation.findUnique({
        where: { id: params.invitationId },
        include: { familyGroup: { select: { ownerUserId: true } } },
      });
      if (!inv) {
        throw new NotFoundError("Family invitation was not found.");
      }
      if (inv.familyGroup.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can revoke invitations.",
        );
      }
      if (inv.status !== "PENDING") {
        throw new ConflictError("Only pending invitations can be revoked.");
      }

      await tx.familyInvitation.update({
        where: { id: inv.id },
        data: { status: "REVOKED" },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_invitation",
        targetId: inv.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_INVITATION_REVOKED" },
      });

      return { revoked: true as const, invitationId: inv.id };
    },
  );
}

export async function resendFamilyInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly invitationId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.invitationId).success) {
    throw new ValidationError("invitationId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();
  const env = getServerEnv();
  const { rawToken, tokenHash } = generateFamilyInvitationTokenPair();
  const nextExpiry = new Date(
    now.getTime() + FAMILY_INVITATION_EXPIRY_HOURS * 3_600_000,
  );

  const updated = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const inv = await tx.familyInvitation.findUnique({
        where: { id: params.invitationId },
        include: { familyGroup: true },
      });
      if (!inv) {
        throw new NotFoundError("Family invitation was not found.");
      }
      if (inv.familyGroup.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can resend invitations.",
        );
      }
      if (inv.status !== "PENDING") {
        throw new ConflictError("Only pending invitations can be resent.");
      }

      const res = await tx.familyInvitation.update({
        where: { id: inv.id },
        data: { tokenHash, expiresAt: nextExpiry },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_invitation",
        targetId: inv.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_INVITATION_RESENT" },
      });

      return { inv: res, groupName: inv.familyGroup.name };
    },
  );

  const inviteUrl = `${env.APP_URL}/account/family/invitations?token=${encodeURIComponent(rawToken)}`;
  await sendPlatformEmail(
    buildFamilyInvitationEmail({
      to: updated.inv.invitedEmail,
      familyGroupName: updated.groupName,
      role: updated.inv.invitedRole,
      inviteUrl,
      token: rawToken,
      expiresAtIso: nextExpiry.toISOString(),
    }),
    env,
  );

  return {
    id: updated.inv.id,
    invitedEmail: updated.inv.invitedEmail,
    status: updated.inv.status,
    expiresAt: updated.inv.expiresAt,
  };
}

export async function expireStaleFamilyInvitations(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.familyGroupId).success) {
    throw new ValidationError("familyGroupId must be a valid UUID.");
  }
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
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
        select: { id: true, ownerUserId: true },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can expire stale invitations.",
        );
      }

      const result = await tx.familyInvitation.updateMany({
        where: {
          familyGroupId: group.id,
          status: "PENDING",
          expiresAt: { lte: now },
        },
        data: { status: "EXPIRED" },
      });

      return { expiredCount: result.count };
    },
  );
}

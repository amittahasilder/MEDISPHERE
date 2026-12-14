import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { resolveEffectiveEntitlementsInTx } from "@/modules/subscriptions";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  type TenantTransactionClient,
} from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import { requireActiveVerifiedPatientActor } from "./patient-authorization";

const createFamilyGroupSchema = z
  .object({
    name: z.string().trim().min(2).max(140),
  })
  .strict();

const updateFamilyGroupSchema = z
  .object({
    name: z.string().trim().min(2).max(140),
  })
  .strict();

const transferOrganizerSchema = z
  .object({
    targetMemberId: z.string().uuid(),
  })
  .strict();

export interface FamilyCapacitySnapshot {
  readonly allowedMultiMember: boolean;
  readonly maxMembers: number;
  readonly effectiveTierCode: string | null;
}

/**
 * Resolves family commercial capacity from the organizer's `PATIENT`
 * subscription entitlements (`PATIENT_FAMILY_WORKSPACE`).
 * Fails closed (`maxMembers = 1`, `allowedMultiMember = false`) if the
 * entitlement is not granted or undefined, while never deleting existing data.
 */
export async function evaluateFamilyCapacityForOwnerInTx(
  tx: TenantTransactionClient,
  params: {
    readonly ownerUserId: string;
    readonly requestId: string;
    readonly now?: Date;
  },
): Promise<FamilyCapacitySnapshot> {
  const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
    owner: {
      ownerType: "USER",
      ownerUserId: params.ownerUserId,
      ownerOrganizationId: null,
      tenantId: null,
      category: "PATIENT",
    },
    actorUserId: params.ownerUserId,
    requestId: params.requestId,
    now: params.now ?? new Date(),
  });

  const wsFeature = snapshot.features["PATIENT_FAMILY_WORKSPACE"];
  if (
    !wsFeature ||
    !wsFeature.allowed ||
    wsFeature.intLimit === null ||
    wsFeature.intLimit <= 1n
  ) {
    return {
      allowedMultiMember: false,
      maxMembers: 1,
      effectiveTierCode: snapshot.effectiveTierCode,
    };
  }

  return {
    allowedMultiMember: true,
    maxMembers: Math.min(20, Number(wsFeature.intLimit)),
    effectiveTierCode: snapshot.effectiveTierCode,
  };
}

/**
 * Minimal non-medical directory projection for family members.
 * NEVER exposes private medical, baseline, DOB, phone, or demographic fields.
 */
function projectMinimalFamilyMember(m: {
  readonly id: string;
  readonly role: string;
  readonly status: string;
  readonly joinedAt: Date;
  readonly user: { readonly id: string; readonly name: string } | null;
}) {
  return {
    memberId: m.id,
    role: m.role,
    status: m.status,
    joinedAt: m.joinedAt,
    displayName: m.user?.name ?? "Dependent Member",
    hasAutomaticMedicalAccess: false as const,
  };
}

export async function createFamilyGroup(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = createFamilyGroupSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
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
      const existingOwned = await tx.familyGroup.count({
        where: {
          ownerUserId: params.actor.userId,
          status: "ACTIVE",
        },
      });
      if (existingOwned >= 1) {
        throw new ConflictError(
          "An active family group already exists for this organizer.",
        );
      }

      const capacity = await evaluateFamilyCapacityForOwnerInTx(tx, {
        ownerUserId: params.actor.userId,
        requestId: params.requestId,
        now,
      });

      const ownPatient = await tx.patientProfile.findUnique({
        where: { userId: params.actor.userId },
        select: { id: true },
      });

      const group = await tx.familyGroup.create({
        data: {
          name: parsed.data.name,
          ownerUserId: params.actor.userId,
          status: "ACTIVE",
          maxMembers: capacity.maxMembers,
        },
      });

      const ownerMember = await tx.familyMember.create({
        data: {
          familyGroupId: group.id,
          userId: params.actor.userId,
          patientId: ownPatient?.id ?? null,
          role: "FAMILY_OWNER",
          status: "ACTIVE",
        },
        include: {
          user: { select: { id: true, name: true } },
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_group",
        targetId: group.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: {
          operation: "FAMILY_GROUP_CREATED",
          maxMembers: capacity.maxMembers,
        },
      });

      return {
        familyGroup: {
          id: group.id,
          name: group.name,
          status: group.status,
          maxMembers: group.maxMembers,
          createdAt: group.createdAt,
        },
        capacity,
        members: [projectMinimalFamilyMember(ownerMember)],
      };
    },
  );
}

export async function getAuthorizedFamilyGroup(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.familyGroupId).success) {
    throw new ValidationError("familyGroupId must be a valid UUID.");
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
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
        include: {
          members: {
            where: { status: "ACTIVE" },
            include: { user: { select: { id: true, name: true } } },
            orderBy: { joinedAt: "asc" },
          },
        },
      });

      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }

      const isAuthorized =
        group.ownerUserId === params.actor.userId ||
        group.members.some((m) => m.userId === params.actor.userId);
      if (!isAuthorized) {
        throw new AuthorizationError(
          "You are not authorized to access this family group.",
        );
      }

      const capacity = await evaluateFamilyCapacityForOwnerInTx(tx, {
        ownerUserId: group.ownerUserId,
        requestId: params.requestId,
      });

      return {
        familyGroup: {
          id: group.id,
          name: group.name,
          status: group.status,
          isOrganizer: group.ownerUserId === params.actor.userId,
          createdAt: group.createdAt,
        },
        capacity,
        members: group.members.map(projectMinimalFamilyMember),
      };
    },
  );
}

export async function listMyFamilyMemberships(params: {
  readonly actor: VerifiedAuthActor;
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
      const memberships = await tx.familyMember.findMany({
        where: {
          userId: params.actor.userId,
          status: "ACTIVE",
        },
        include: {
          familyGroup: {
            select: {
              id: true,
              name: true,
              status: true,
              ownerUserId: true,
              createdAt: true,
            },
          },
        },
        orderBy: { joinedAt: "desc" },
      });

      return memberships.map((m) => ({
        memberId: m.id,
        role: m.role,
        joinedAt: m.joinedAt,
        familyGroup: {
          id: m.familyGroup.id,
          name: m.familyGroup.name,
          status: m.familyGroup.status,
          isOrganizer: m.familyGroup.ownerUserId === params.actor.userId,
        },
        hasAutomaticMedicalAccess: false as const,
      }));
    },
  );
}

export async function updateFamilyGroupDetails(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.familyGroupId).success) {
    throw new ValidationError("familyGroupId must be a valid UUID.");
  }
  const parsed = updateFamilyGroupSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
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
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can update family group details.",
        );
      }
      if (group.status !== "ACTIVE") {
        throw new ConflictError("Cannot update an archived family group.");
      }

      const updated = await tx.familyGroup.update({
        where: { id: group.id },
        data: { name: parsed.data.name },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_group",
        targetId: group.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_GROUP_UPDATED" },
      });

      return updated;
    },
  );
}

export async function leaveFamilyGroup(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.familyGroupId).success) {
    throw new ValidationError("familyGroupId must be a valid UUID.");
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
      await tx.$queryRaw`
        SELECT id FROM public.family_groups WHERE id = ${params.familyGroupId}::uuid FOR UPDATE
      `;
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId === params.actor.userId) {
        throw new ConflictError(
          "The active family organizer cannot leave without transferring organizer authority or archiving the family group.",
        );
      }

      const membership = await tx.familyMember.findFirst({
        where: {
          familyGroupId: group.id,
          userId: params.actor.userId,
          status: "ACTIVE",
        },
      });
      if (!membership) {
        throw new NotFoundError("Active family membership was not found.");
      }

      await tx.familyMember.update({
        where: { id: membership.id },
        data: { status: "REMOVED", removedAt: new Date() },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_group",
        targetId: group.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_MEMBER_LEFT", memberId: membership.id },
      });

      return { left: true as const, familyGroupId: group.id };
    },
  );
}

export async function removeFamilyMember(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly memberId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (
    !z.string().uuid().safeParse(params.familyGroupId).success ||
    !z.string().uuid().safeParse(params.memberId).success
  ) {
    throw new ValidationError("familyGroupId and memberId must be valid UUIDs.");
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
      await tx.$queryRaw`
        SELECT id FROM public.family_groups WHERE id = ${params.familyGroupId}::uuid FOR UPDATE
      `;
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can remove members.",
        );
      }

      const target = await tx.familyMember.findFirst({
        where: {
          id: params.memberId,
          familyGroupId: group.id,
          status: "ACTIVE",
        },
      });
      if (!target) {
        throw new NotFoundError("Active family member was not found.");
      }
      if (target.userId === group.ownerUserId || target.role === "FAMILY_OWNER") {
        throw new ConflictError(
          "Cannot remove the active family organizer. Transfer organizer authority first.",
        );
      }

      await tx.familyMember.update({
        where: { id: target.id },
        data: { status: "REMOVED", removedAt: new Date() },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_group",
        targetId: group.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_MEMBER_REMOVED", memberId: target.id },
      });

      return { removed: true as const, memberId: target.id };
    },
  );
}

export async function transferFamilyOrganizer(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.familyGroupId).success) {
    throw new ValidationError("familyGroupId must be a valid UUID.");
  }
  const parsed = transferOrganizerSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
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
      await tx.$queryRaw`
        SELECT id FROM public.family_groups WHERE id = ${params.familyGroupId}::uuid FOR UPDATE
      `;
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the current family organizer can transfer organizer authority.",
        );
      }
      if (group.status !== "ACTIVE") {
        throw new ConflictError("Cannot transfer organizer on an archived group.");
      }

      const target = await tx.familyMember.findFirst({
        where: {
          id: parsed.data.targetMemberId,
          familyGroupId: group.id,
          status: "ACTIVE",
        },
      });
      if (!target || !target.userId) {
        throw new NotFoundError(
          "Target adult member with a verified user account was not found in this family group.",
        );
      }
      if (target.role === "MINOR_MEMBER") {
        throw new AuthorizationError(
          "Minor members cannot hold family organizer authority.",
        );
      }
      if (target.userId === group.ownerUserId) {
        throw new ConflictError("Target member is already the family organizer.");
      }

      const currentOwnerMember = await tx.familyMember.findFirst({
        where: {
          familyGroupId: group.id,
          userId: group.ownerUserId,
          status: "ACTIVE",
        },
      });

      await tx.familyGroup.update({
        where: { id: group.id },
        data: { ownerUserId: target.userId },
      });

      await tx.familyMember.update({
        where: { id: target.id },
        data: { role: "FAMILY_OWNER" },
      });

      if (currentOwnerMember) {
        await tx.familyMember.update({
          where: { id: currentOwnerMember.id },
          data: { role: "ADULT_MEMBER" },
        });
      }

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "WARNING",
        userId: params.actor.userId,
        targetType: "family_group",
        targetId: group.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: {
          operation: "FAMILY_ORGANIZER_TRANSFERRED",
          newOwnerUserId: target.userId,
        },
      });

      return {
        transferred: true as const,
        familyGroupId: group.id,
        newOwnerUserId: target.userId,
      };
    },
  );
}

/**
 * Safely archives a family group without deleting any independent patient
 * profiles, guardian relationships, or historical records.
 */
export async function archiveFamilyGroup(params: {
  readonly actor: VerifiedAuthActor;
  readonly familyGroupId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  if (!z.string().uuid().safeParse(params.familyGroupId).success) {
    throw new ValidationError("familyGroupId must be a valid UUID.");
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
      await tx.$queryRaw`
        SELECT id FROM public.family_groups WHERE id = ${params.familyGroupId}::uuid FOR UPDATE
      `;
      const group = await tx.familyGroup.findUnique({
        where: { id: params.familyGroupId },
      });
      if (!group) {
        throw new NotFoundError("Family group was not found.");
      }
      if (group.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "Only the family organizer can archive this family group.",
        );
      }
      if (group.status === "ARCHIVED") {
        return { archived: true as const, familyGroupId: group.id };
      }

      await tx.familyGroup.update({
        where: { id: group.id },
        data: { status: "ARCHIVED" },
      });

      await tx.familyInvitation.updateMany({
        where: { familyGroupId: group.id, status: "PENDING" },
        data: { status: "REVOKED" },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "AUTHORIZATION",
        severity: "INFO",
        userId: params.actor.userId,
        targetType: "family_group",
        targetId: group.id,
        actorScope: "PATIENT",
        requestId: params.requestId,
        metadata: { operation: "FAMILY_GROUP_ARCHIVED" },
      });

      return { archived: true as const, familyGroupId: group.id };
    },
  );
}

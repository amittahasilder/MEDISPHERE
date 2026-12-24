import "server-only";
import crypto from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  buildCaregiverInvitationEmail,
  sendPlatformEmail,
} from "@/platform/email";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import { writePatientAccessAuditInTx } from "./patient-audit-service";
import {
  authorizePatientSubjectAccess,
  requireActiveVerifiedPatientActor,
} from "./patient-authorization";

const CAREGIVER_INVITATION_EXPIRY_HOURS = 72;

const inviteCaregiverSchema = z
  .object({
    patientId: z.string().uuid(),
    invitedEmail: z.string().trim().email().max(320),
    relationshipLabel: z.string().trim().min(2).max(100),
    proposedScope: z
      .enum([
        "APPOINTMENTS_ONLY",
        "EMERGENCY_CONTACT",
        "CARE_COORDINATION",
        "FULL_DELEGATED_VIEW",
      ])
      .default("CARE_COORDINATION"),
  })
  .strict();

const acceptCaregiverTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(256),
    expiresAt: z.coerce.date().optional(),
  })
  .strict();

const caregiverStatusReasonSchema = z
  .object({
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export function hashCaregiverInvitationToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateCaregiverTokenPair(): {
  readonly rawToken: string;
  readonly tokenHash: string;
} {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashCaregiverInvitationToken(rawToken) };
}

/**
 * Invites a verified-email caregiver for a patient subject.
 * - Only patient owner or verified guardian (`PATIENT_CONSENT_MANAGE`) may invite.
 * - Stores SHA-256 token hash only; raw token is never returned or logged.
 * - Accepting the invitation activates the relationship ONLY — it NEVER grants
 *   automatic medical access without a separate explicit PatientConsentGrant.
 */
export async function inviteCaregiver(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = inviteCaregiverSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const normalizedEmail = data.invitedEmail.toLowerCase();
  if (normalizedEmail === params.actor.email.toLowerCase()) {
    throw new ValidationError("You cannot invite yourself as your own caregiver.");
  }

  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();
  const env = getServerEnv();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: data.patientId,
    action: "PATIENT_CONSENT_MANAGE",
    requestId: params.requestId,
    now,
    prisma,
  });

  const { rawToken, tokenHash } = generateCaregiverTokenPair();
  const expiresAt = new Date(
    now.getTime() + CAREGIVER_INVITATION_EXPIRY_HOURS * 3_600_000,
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
        SELECT id FROM public.patients WHERE id = ${data.patientId}::uuid FOR UPDATE
      `;

      await tx.caregiverInvitation.updateMany({
        where: {
          patientId: data.patientId,
          status: "PENDING",
          expiresAt: { lte: now },
        },
        data: { status: "EXPIRED" },
      });

      const [existingPending, existingActiveRel] = await Promise.all([
        tx.caregiverInvitation.findFirst({
          where: {
            patientId: data.patientId,
            invitedEmail: normalizedEmail,
            status: "PENDING",
          },
          select: { id: true },
        }),
        tx.caregiverRelationship.findFirst({
          where: {
            patientId: data.patientId,
            status: { in: ["ACTIVE", "PENDING_CONSENT", "SUSPENDED"] },
            caregiverUser: { email: normalizedEmail },
          },
          select: { id: true },
        }),
      ]);

      if (existingActiveRel) {
        throw new ConflictError(
          "A caregiver relationship already exists for this user and patient.",
        );
      }
      if (existingPending) {
        throw new ConflictError(
          "A pending caregiver invitation already exists for this email address.",
        );
      }

      const invitation = await tx.caregiverInvitation.create({
        data: {
          patientId: data.patientId,
          invitedEmail: normalizedEmail,
          relationshipLabel: data.relationshipLabel,
          proposedScope: data.proposedScope,
          tokenHash,
          status: "PENDING",
          expiresAt,
          invitedByUserId: params.actor.userId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: data.patientId,
        actorUserId: params.actor.userId,
        action: "CAREGIVER_INVITATION_CREATED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          invitationId: invitation.id,
          proposedScope: invitation.proposedScope,
        },
      });

      return invitation;
    },
  );

  const inviteUrl = `${env.APP_URL}/account/caregivers/invitations?token=${encodeURIComponent(rawToken)}`;
  await sendPlatformEmail(
    buildCaregiverInvitationEmail({
      to: normalizedEmail,
      relationshipLabel: created.relationshipLabel,
      proposedScope: created.proposedScope,
      inviteUrl,
      token: rawToken,
      expiresAtIso: expiresAt.toISOString(),
    }),
    env,
  );

  return {
    id: created.id,
    patientId: created.patientId,
    invitedEmail: created.invitedEmail,
    relationshipLabel: created.relationshipLabel,
    proposedScope: created.proposedScope,
    status: created.status,
    expiresAt: created.expiresAt,
  };
}

/**
 * Single-use, verified-email-bound atomic caregiver invitation acceptance.
 * Activates the CaregiverRelationship ONLY — never grants medical access
 * until an explicit PatientConsentGrant is separately issued by the patient.
 */
export async function acceptCaregiverInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  requireActiveVerifiedPatientActor(params.actor);
  const parsed = acceptCaregiverTokenSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError("Valid caregiver invitation token is required.");
  }
  const tokenHash = hashCaregiverInvitationToken(parsed.data.token);
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{ id: string; patient_id: string }>
        >`
          SELECT id::text, patient_id::text
          FROM public.caregiver_invitations
          WHERE token_hash = ${tokenHash}
          FOR UPDATE
        `;
        if (!locked[0]) {
          throw new NotFoundError(
            "Caregiver invitation was not found or is invalid.",
          );
        }

        const invitation = await tx.caregiverInvitation.findUniqueOrThrow({
          where: { id: locked[0].id },
        });

        if (invitation.status !== "PENDING") {
          throw new ConflictError(
            `Caregiver invitation cannot be accepted (status: ${invitation.status}).`,
          );
        }
        if (invitation.expiresAt.getTime() <= now.getTime()) {
          await tx.caregiverInvitation.update({
            where: { id: invitation.id },
            data: { status: "EXPIRED" },
          });
          throw new ConflictError("Caregiver invitation has expired.");
        }
        if (
          invitation.invitedEmail.toLowerCase() !==
          params.actor.email.toLowerCase()
        ) {
          throw new AuthorizationError(
            "This caregiver invitation is bound to a different verified email address.",
          );
        }

        await tx.caregiverInvitation.update({
          where: { id: invitation.id },
          data: {
            status: "ACCEPTED",
            acceptedByUserId: params.actor.userId,
          },
        });

        const existingRel = await tx.caregiverRelationship.findUnique({
          where: {
            patientId_caregiverUserId: {
              patientId: invitation.patientId,
              caregiverUserId: params.actor.userId,
            },
          },
        });

        let relationship;
        if (existingRel) {
          if (
            existingRel.status === "ACTIVE" ||
            existingRel.status === "SUSPENDED"
          ) {
            throw new ConflictError(
              "A caregiver relationship already exists for this user and patient.",
            );
          }
          relationship = await tx.caregiverRelationship.update({
            where: { id: existingRel.id },
            data: {
              status: "ACTIVE",
              scope: invitation.proposedScope,
              relationshipLabel: invitation.relationshipLabel,
              grantedByUserId: invitation.invitedByUserId,
              grantedAt: now,
              suspendedAt: null,
              suspensionReason: null,
              revokedAt: null,
              revocationReason: null,
              expiresAt: parsed.data.expiresAt ?? null,
            },
          });
        } else {
          relationship = await tx.caregiverRelationship.create({
            data: {
              patientId: invitation.patientId,
              caregiverUserId: params.actor.userId,
              relationshipLabel: invitation.relationshipLabel,
              status: "ACTIVE",
              scope: invitation.proposedScope,
              grantedByUserId: invitation.invitedByUserId,
              grantedAt: now,
              expiresAt: parsed.data.expiresAt ?? null,
            },
          });
        }

        await tx.caregiverRelationshipEvent.create({
          data: {
            caregiverRelationshipId: relationship.id,
            actorUserId: params.actor.userId,
            eventType: "ACTIVATED",
            fromStatus: existingRel?.status ?? "PENDING_CONSENT",
            toStatus: "ACTIVE",
            reason: "Caregiver accepted verified-email invitation.",
            requestId: params.requestId,
          },
        });

        await writePatientAccessAuditInTx(tx, {
          patientId: invitation.patientId,
          actorUserId: params.actor.userId,
          action: "CAREGIVER_RELATIONSHIP_ACTIVATED",
          outcome: "ALLOWED",
          reasonCode: "ALLOW_SELF_OWNER",
          requestId: params.requestId,
          metadata: {
            caregiverRelationshipId: relationship.id,
            grantsAutomaticMedicalAccess: false,
          },
        });

        return {
          relationshipId: relationship.id,
          patientId: relationship.patientId,
          status: relationship.status,
          scope: relationship.scope,
          hasAutomaticMedicalAccess: false as const,
        };
      },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ConflictError(
        "A caregiver relationship already exists for this user and patient.",
      );
    }
    throw error;
  }
}

export async function rejectCaregiverInvitation(params: {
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
      const inv = await tx.caregiverInvitation.findUnique({
        where: { id: params.invitationId },
      });
      if (!inv) {
        throw new NotFoundError("Caregiver invitation was not found.");
      }
      if (inv.invitedEmail.toLowerCase() !== params.actor.email.toLowerCase()) {
        throw new AuthorizationError(
          "You cannot reject a caregiver invitation addressed to another email.",
        );
      }
      if (inv.status !== "PENDING") {
        throw new ConflictError("Only pending invitations can be rejected.");
      }
      await tx.caregiverInvitation.update({
        where: { id: inv.id },
        data: { status: "REJECTED" },
      });
      return { rejected: true as const, invitationId: inv.id };
    },
  );
}

export async function suspendCaregiverRelationship(params: {
  readonly actor: VerifiedAuthActor;
  readonly relationshipId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.relationshipId).success) {
    throw new ValidationError("relationshipId must be a valid UUID.");
  }
  const parsed = caregiverStatusReasonSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const relLookup = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.caregiverRelationship.findUnique({
        where: { id: params.relationshipId },
        select: { id: true, patientId: true },
      }),
  );
  if (!relLookup) {
    throw new NotFoundError("Caregiver relationship was not found.");
  }

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: relLookup.patientId,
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
      const rel = await tx.caregiverRelationship.findUniqueOrThrow({
        where: { id: params.relationshipId },
      });
      if (rel.status !== "ACTIVE") {
        throw new ConflictError(
          `Only ACTIVE caregiver relationships can be suspended (current: ${rel.status}).`,
        );
      }

      const updated = await tx.caregiverRelationship.update({
        where: { id: rel.id },
        data: {
          status: "SUSPENDED",
          suspendedAt: now,
          suspensionReason: parsed.data.reason,
        },
      });

      await tx.caregiverRelationshipEvent.create({
        data: {
          caregiverRelationshipId: rel.id,
          actorUserId: params.actor.userId,
          eventType: "SUSPENDED",
          fromStatus: rel.status,
          toStatus: "SUSPENDED",
          reason: parsed.data.reason,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: rel.patientId,
        actorUserId: params.actor.userId,
        action: "CAREGIVER_RELATIONSHIP_SUSPENDED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { caregiverRelationshipId: rel.id },
      });

      return updated;
    },
  );
}

export async function revokeCaregiverRelationship(params: {
  readonly actor: VerifiedAuthActor;
  readonly relationshipId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.relationshipId).success) {
    throw new ValidationError("relationshipId must be a valid UUID.");
  }
  const parsed = caregiverStatusReasonSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const relLookup = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.caregiverRelationship.findUnique({
        where: { id: params.relationshipId },
        select: { id: true, patientId: true, caregiverUserId: true },
      }),
  );
  if (!relLookup) {
    throw new NotFoundError("Caregiver relationship was not found.");
  }

  // Either the caregiver relinquishes their own role, or patient/guardian revokes
  if (relLookup.caregiverUserId !== params.actor.userId) {
    await authorizePatientSubjectAccess({
      actor: params.actor,
      patientId: relLookup.patientId,
      action: "PATIENT_CONSENT_MANAGE",
      requestId: params.requestId,
      now,
      prisma,
    });
  } else {
    requireActiveVerifiedPatientActor(params.actor);
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.caregiver_relationships WHERE id = ${params.relationshipId}::uuid FOR UPDATE
      `;
      const rel = await tx.caregiverRelationship.findUniqueOrThrow({
        where: { id: params.relationshipId },
      });
      if (rel.status === "REVOKED") {
        throw new ConflictError("Caregiver relationship is already revoked.");
      }

      const updated = await tx.caregiverRelationship.update({
        where: { id: rel.id },
        data: {
          status: "REVOKED",
          suspendedAt: null,
          suspensionReason: null,
          revokedAt: now,
          revocationReason: parsed.data.reason,
        },
      });

      // Automatically revoke linked active caregiver consent grants for defense in depth
      await tx.patientConsentGrant.updateMany({
        where: {
          patientId: rel.patientId,
          granteeUserId: rel.caregiverUserId,
          granteeType: "CAREGIVER_USER",
          status: "ACTIVE",
        },
        data: {
          status: "REVOKED",
          revokedAt: now,
          revocationReason: "Linked caregiver relationship revoked.",
        },
      });

      await tx.caregiverRelationshipEvent.create({
        data: {
          caregiverRelationshipId: rel.id,
          actorUserId: params.actor.userId,
          eventType: "REVOKED",
          fromStatus: rel.status,
          toStatus: "REVOKED",
          reason: parsed.data.reason,
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: rel.patientId,
        actorUserId: params.actor.userId,
        action: "CAREGIVER_RELATIONSHIP_REVOKED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { caregiverRelationshipId: rel.id },
      });

      return updated;
    },
  );
}

export async function listCaregiverRelationshipHistory(params: {
  readonly actor: VerifiedAuthActor;
  readonly relationshipId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.relationshipId).success) {
    throw new ValidationError("relationshipId must be a valid UUID.");
  }
  requireActiveVerifiedPatientActor(params.actor);
  const prisma = params.prisma ?? getPrismaClient();

  const rel = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.caregiverRelationship.findUnique({
        where: { id: params.relationshipId },
        select: { id: true, patientId: true, caregiverUserId: true },
      }),
  );
  if (!rel) {
    throw new NotFoundError("Caregiver relationship was not found.");
  }

  if (rel.caregiverUserId !== params.actor.userId) {
    await authorizePatientSubjectAccess({
      actor: params.actor,
      patientId: rel.patientId,
      action: "PATIENT_CONSENT_MANAGE",
      requestId: params.requestId,
      prisma,
    });
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.caregiverRelationshipEvent.findMany({
        where: { caregiverRelationshipId: rel.id },
        orderBy: { occurredAt: "asc" },
      }),
  );
}

/**
 * Revokes a pending caregiver invitation before acceptance.
 */
export async function revokeCaregiverInvitation(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly invitationId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  if (!z.string().uuid().safeParse(params.invitationId).success) {
    throw new ValidationError("invitationId must be a valid UUID.");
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
      const inv = await tx.caregiverInvitation.findUnique({
        where: { id: params.invitationId },
      });
      if (!inv || inv.patientId !== params.patientId) {
        throw new NotFoundError("Caregiver invitation was not found.");
      }
      if (inv.status !== "PENDING") {
        throw new ConflictError(
          `Caregiver invitation cannot be revoked from status ${inv.status}.`,
        );
      }

      const updated = await tx.caregiverInvitation.update({
        where: { id: inv.id },
        data: { status: "REVOKED" },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: params.patientId,
        actorUserId: params.actor.userId,
        action: "CAREGIVER_INVITATION_REVOKED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { invitationId: inv.id },
      });

      return {
        invitationId: updated.id,
        patientId: updated.patientId,
        status: updated.status,
      };
    },
  );
}

/**
 * Lists authorized caregiver relationships for a patient (paginated).
 * Explicitly marks `hasAutomaticMedicalAccess: false`.
 */
export async function listCaregiverRelationships(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const take = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const skip = Math.max(params.offset ?? 0, 0);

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
      const rows = await tx.caregiverRelationship.findMany({
        where: { patientId: params.patientId },
        select: {
          id: true,
          patientId: true,
          caregiverUserId: true,
          relationshipLabel: true,
          scope: true,
          status: true,
          expiresAt: true,
          suspendedAt: true,
          suspensionReason: true,
          revokedAt: true,
          revocationReason: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: "desc" },
        take,
        skip,
      });

      return rows.map((row) => ({
        ...row,
        hasAutomaticMedicalAccess: false as const,
      }));
    },
  );
}

/**
 * Lists caregiver invitations sent for an authorized patient (NEVER returns tokenHash).
 */
export async function listCaregiverInvitations(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const take = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const skip = Math.max(params.offset ?? 0, 0);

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
      tx.caregiverInvitation.findMany({
        where: { patientId: params.patientId },
        select: {
          id: true,
          patientId: true,
          invitedEmail: true,
          relationshipLabel: true,
          proposedScope: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take,
        skip,
      }),
  );
}

/**
 * Lists incoming caregiver invitations addressed to the authenticated user's verified email.
 * Never exposes tokenHash or private patient health details.
 */
export async function listMyIncomingCaregiverInvitations(params: {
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
    async (tx) =>
      tx.caregiverInvitation.findMany({
        where: {
          invitedEmail: params.actor.email.toLowerCase(),
          status: "PENDING",
        },
        select: {
          id: true,
          patientId: true,
          invitedEmail: true,
          relationshipLabel: true,
          proposedScope: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
  );
}

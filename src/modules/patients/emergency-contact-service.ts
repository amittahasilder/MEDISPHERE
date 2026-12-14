import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withUserAccountTransaction } from "@/platform/db/tenant-context";
import { NotFoundError, ValidationError } from "@/platform/errors";
import { writePatientAccessAuditInTx } from "./patient-audit-service";
import { authorizePatientSubjectAccess } from "./patient-authorization";

const MAX_EMERGENCY_CONTACTS_PER_PATIENT = 5;

const addEmergencyContactSchema = z
  .object({
    contactName: z.string().trim().min(2).max(160),
    relationship: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(6).max(32),
    alternatePhone: z.string().trim().min(6).max(32).optional(),
    contactEmail: z.string().trim().email().max(160).optional(),
    isPrimary: z.boolean().default(false),
    notes: z.string().trim().max(200).optional(),
  })
  .strict();

const updateEmergencyContactSchema = z
  .object({
    contactName: z.string().trim().min(2).max(160).optional(),
    relationship: z.string().trim().min(2).max(80).optional(),
    phone: z.string().trim().min(6).max(32).optional(),
    alternatePhone: z.string().trim().min(6).max(32).nullable().optional(),
    isPrimary: z.boolean().optional(),
    notes: z.string().trim().max(200).nullable().optional(),
  })
  .strict();

/**
 * Safety-floor emergency contact management.
 * - Available regardless of commercial subscription status.
 * - Strictly isolated via ReBAC + PostgreSQL FORCE RLS.
 * - Never grants guardian, caregiver, or medical decision-maker authority.
 */
export async function addEmergencyContact(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const parsed = addEmergencyContactSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_PROFILE_WRITE",
    requestId: params.requestId,
    prisma,
  });

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const existingCount = await tx.patientEmergencyContact.count({
        where: { patientId: params.patientId },
      });
      if (existingCount >= MAX_EMERGENCY_CONTACTS_PER_PATIENT) {
        throw new ValidationError(
          `Maximum of ${MAX_EMERGENCY_CONTACTS_PER_PATIENT} emergency contacts allowed per patient.`,
        );
      }

      const shouldBePrimary = data.isPrimary || existingCount === 0;
      if (shouldBePrimary) {
        await tx.patientEmergencyContact.updateMany({
          where: { patientId: params.patientId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const combinedNotes = [
        data.notes,
        data.contactEmail ? `Email: ${data.contactEmail}` : undefined,
      ]
        .filter(Boolean)
        .join(" | ")
        .slice(0, 300);

      const created = await tx.patientEmergencyContact.create({
        data: {
          patientId: params.patientId,
          contactName: data.contactName,
          relationship: data.relationship,
          phone: data.phone,
          alternatePhone: data.alternatePhone ?? null,
          isPrimary: shouldBePrimary,
          notes: combinedNotes || null,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: params.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_EMERGENCY_CONTACT_ADDED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: {
          contactId: created.id,
          isPrimary: created.isPrimary,
        },
      });

      return created;
    },
  );
}

export async function listEmergencyContacts(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_EMERGENCY_READ",
    requestId: params.requestId,
    prisma,
  });

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientEmergencyContact.findMany({
        where: { patientId: params.patientId },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      }),
  );
}

export async function updateEmergencyContact(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly contactId: string;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (
    !z.string().uuid().safeParse(params.patientId).success ||
    !z.string().uuid().safeParse(params.contactId).success
  ) {
    throw new ValidationError("patientId and contactId must be valid UUIDs.");
  }
  const parsed = updateEmergencyContactSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_PROFILE_WRITE",
    requestId: params.requestId,
    prisma,
  });

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.patientEmergencyContact.findFirst({
        where: { id: params.contactId, patientId: params.patientId },
      });
      if (!existing) {
        throw new NotFoundError("Emergency contact was not found.");
      }

      if (data.isPrimary === true) {
        await tx.patientEmergencyContact.updateMany({
          where: {
            patientId: params.patientId,
            isPrimary: true,
            id: { not: params.contactId },
          },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.patientEmergencyContact.update({
        where: { id: params.contactId },
        data: {
          ...(data.contactName !== undefined
            ? { contactName: data.contactName }
            : {}),
          ...(data.relationship !== undefined
            ? { relationship: data.relationship }
            : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.alternatePhone !== undefined
            ? { alternatePhone: data.alternatePhone }
            : {}),
          ...(data.isPrimary !== undefined ? { isPrimary: data.isPrimary } : {}),
          ...(data.notes !== undefined ? { notes: data.notes } : {}),
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: params.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_EMERGENCY_CONTACT_UPDATED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { contactId: updated.id, isPrimary: updated.isPrimary },
      });

      return updated;
    },
  );
}

export async function setPrimaryEmergencyContact(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly contactId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  return updateEmergencyContact({
    actor: params.actor,
    patientId: params.patientId,
    contactId: params.contactId,
    input: { isPrimary: true },
    requestId: params.requestId,
    ...(params.prisma ? { prisma: params.prisma } : {}),
  });
}

export async function removeEmergencyContact(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly contactId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (
    !z.string().uuid().safeParse(params.patientId).success ||
    !z.string().uuid().safeParse(params.contactId).success
  ) {
    throw new ValidationError("patientId and contactId must be valid UUIDs.");
  }
  const prisma = params.prisma ?? getPrismaClient();

  await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_PROFILE_WRITE",
    requestId: params.requestId,
    prisma,
  });

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.patientEmergencyContact.findFirst({
        where: { id: params.contactId, patientId: params.patientId },
      });
      if (!existing) {
        throw new NotFoundError("Emergency contact was not found.");
      }

      await tx.patientEmergencyContact.delete({
        where: { id: params.contactId },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: params.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_EMERGENCY_CONTACT_REMOVED",
        outcome: "ALLOWED",
        reasonCode: "ALLOW_SELF_OWNER",
        requestId: params.requestId,
        metadata: { contactId: params.contactId },
      });

      return { removed: true as const, contactId: params.contactId };
    },
  );
}

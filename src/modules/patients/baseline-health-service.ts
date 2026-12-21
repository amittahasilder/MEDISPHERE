import "server-only";
import type { PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import type { VerifiedAuthActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withUserAccountTransaction } from "@/platform/db/tenant-context";
import { ValidationError } from "@/platform/errors";
import type { BaselineHealthCategory } from "./domain/rebac-policy";
import { writePatientAccessAuditInTx } from "./patient-audit-service";
import { authorizePatientSubjectAccess } from "./patient-authorization";

const reportingStatusSchema = z.enum([
  "UNKNOWN",
  "NONE_REPORTED",
  "PATIENT_REPORTED",
]);

const upsertBaselineHealthSchema = z
  .object({
    bloodGroup: z
      .enum([
        "A_POS",
        "A_NEG",
        "B_POS",
        "B_NEG",
        "AB_POS",
        "AB_NEG",
        "O_POS",
        "O_NEG",
        "UNKNOWN",
      ])
      .optional(),
    bloodGroupStatus: reportingStatusSchema.optional(),
    allergiesStatus: reportingStatusSchema.optional(),
    allergiesSummary: z.string().trim().max(1000).nullable().optional(),
    conditionsStatus: reportingStatusSchema.optional(),
    chronicConditionsSummary: z.string().trim().max(1000).nullable().optional(),
    medicationsStatus: reportingStatusSchema.optional(),
    currentMedicationsSummary: z.string().trim().max(1000).nullable().optional(),
    notesStatus: reportingStatusSchema.optional(),
    emergencyNotes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

function normalizeCategoryField(
  categoryName: string,
  status: "UNKNOWN" | "NONE_REPORTED" | "PATIENT_REPORTED" | undefined,
  summary: string | null | undefined,
): {
  readonly status?: "UNKNOWN" | "NONE_REPORTED" | "PATIENT_REPORTED";
  readonly summary?: string | null;
} {
  if (status === undefined && summary === undefined) {
    return {};
  }
  const effectiveStatus =
    status ?? (summary && summary.trim().length > 0 ? "PATIENT_REPORTED" : "UNKNOWN");

  if (effectiveStatus === "PATIENT_REPORTED") {
    if (!summary || summary.trim().length === 0) {
      throw new ValidationError(
        `${categoryName} summary text is required when status is PATIENT_REPORTED.`,
      );
    }
    return { status: "PATIENT_REPORTED", summary: summary.trim() };
  }
  // UNKNOWN or NONE_REPORTED clears any stale text cleanly
  return { status: effectiveStatus, summary: null };
}

/**
 * Patient-controlled CRUD for non-diagnostic baseline health summaries.
 * - Distinguishes UNKNOWN, NONE_REPORTED, and PATIENT_REPORTED provenance.
 * - Never presents data as clinician-verified (`clinicianVerified: false`).
 * - Subscription-independent safety-floor control.
 * - Never logs sensitive medical text in audit or history tables.
 */
export async function upsertPatientBaselineHealth(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const parsed = upsertBaselineHealthSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const auth = await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_BASELINE_WRITE",
    requestId: params.requestId,
    now,
    prisma,
  });

  const allergies = normalizeCategoryField(
    "Allergies",
    data.allergiesStatus,
    data.allergiesSummary,
  );
  const conditions = normalizeCategoryField(
    "Conditions",
    data.conditionsStatus,
    data.chronicConditionsSummary,
  );
  const medications = normalizeCategoryField(
    "Medications",
    data.medicationsStatus,
    data.currentMedicationsSummary,
  );
  const notes = normalizeCategoryField(
    "Emergency notes",
    data.notesStatus,
    data.emergencyNotes,
  );

  const changedCategories: BaselineHealthCategory[] = [];
  if (data.bloodGroup !== undefined || data.bloodGroupStatus !== undefined) {
    changedCategories.push("BLOOD_GROUP");
  }
  if (allergies.status !== undefined) changedCategories.push("ALLERGIES");
  if (conditions.status !== undefined) changedCategories.push("CONDITIONS");
  if (medications.status !== undefined) changedCategories.push("MEDICATIONS");
  if (notes.status !== undefined) changedCategories.push("EMERGENCY_NOTES");

  if (changedCategories.length === 0) {
    throw new ValidationError("At least one baseline health category must be updated.");
  }

  const effectiveBloodGroupStatus =
    data.bloodGroupStatus ??
    (data.bloodGroup && data.bloodGroup !== "UNKNOWN"
      ? "PATIENT_REPORTED"
      : data.bloodGroup === "UNKNOWN"
        ? "UNKNOWN"
        : undefined);

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      if (data.bloodGroup !== undefined) {
        await tx.patientProfile.update({
          where: { id: params.patientId },
          data: { bloodGroup: data.bloodGroup },
        });
      }

      const upserted = await tx.patientBaselineProfile.upsert({
        where: { patientId: params.patientId },
        create: {
          patientId: params.patientId,
          bloodGroupStatus: effectiveBloodGroupStatus ?? "UNKNOWN",
          allergiesStatus: allergies.status ?? "UNKNOWN",
          allergiesSummary: allergies.summary ?? null,
          conditionsStatus: conditions.status ?? "UNKNOWN",
          chronicConditionsSummary: conditions.summary ?? null,
          medicationsStatus: medications.status ?? "UNKNOWN",
          currentMedicationsSummary: medications.summary ?? null,
          notesStatus: notes.status ?? "UNKNOWN",
          emergencyNotes: notes.summary ?? null,
          provenanceLabel: "PATIENT_REPORTED_UNVERIFIED",
          lastReviewedAt: now,
          updatedByUserId: params.actor.userId,
        },
        update: {
          ...(effectiveBloodGroupStatus !== undefined
            ? { bloodGroupStatus: effectiveBloodGroupStatus }
            : {}),
          ...(allergies.status !== undefined
            ? {
                allergiesStatus: allergies.status,
                allergiesSummary: allergies.summary ?? null,
              }
            : {}),
          ...(conditions.status !== undefined
            ? {
                conditionsStatus: conditions.status,
                chronicConditionsSummary: conditions.summary ?? null,
              }
            : {}),
          ...(medications.status !== undefined
            ? {
                medicationsStatus: medications.status,
                currentMedicationsSummary: medications.summary ?? null,
              }
            : {}),
          ...(notes.status !== undefined
            ? {
                notesStatus: notes.status,
                emergencyNotes: notes.summary ?? null,
              }
            : {}),
          provenanceLabel: "PATIENT_REPORTED_UNVERIFIED",
          lastReviewedAt: now,
          updatedByUserId: params.actor.userId,
        },
      });

      await tx.patientBaselineHistoryEvent.create({
        data: {
          patientId: params.patientId,
          actorUserId: params.actor.userId,
          changedCategories,
          provenanceLabel: "PATIENT_REPORTED_UNVERIFIED",
          requestId: params.requestId,
        },
      });

      await writePatientAccessAuditInTx(tx, {
        patientId: params.patientId,
        actorUserId: params.actor.userId,
        action: "PATIENT_BASELINE_HEALTH_UPDATED",
        outcome: "ALLOWED",
        reasonCode: auth.decision.reasonCode,
        requestId: params.requestId,
        metadata: {
          changedCategories: changedCategories.join(","),
          provenance: "PATIENT_REPORTED_UNVERIFIED",
        },
      });

      return {
        patientId: upserted.patientId,
        provenanceLabel: "PATIENT_REPORTED_UNVERIFIED" as const,
        clinicianVerified: false as const,
        bloodGroupStatus: upserted.bloodGroupStatus,
        allergiesStatus: upserted.allergiesStatus,
        allergiesSummary: upserted.allergiesSummary,
        conditionsStatus: upserted.conditionsStatus,
        chronicConditionsSummary: upserted.chronicConditionsSummary,
        medicationsStatus: upserted.medicationsStatus,
        currentMedicationsSummary: upserted.currentMedicationsSummary,
        notesStatus: upserted.notesStatus,
        emergencyNotes: upserted.emergencyNotes,
        lastReviewedAt: upserted.lastReviewedAt,
      };
    },
  );
}

/**
 * Retrieves a patient's baseline health summary with STRICT field-level
 * consent category projection (never relying on PostgreSQL row-level security
 * alone when a baseline row contains multiple sensitive categories).
 */
export async function getPatientBaselineHealth(params: {
  readonly actor: VerifiedAuthActor;
  readonly patientId: string;
  readonly requestedPurpose?: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.patientId).success) {
    throw new ValidationError("patientId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const auth = await authorizePatientSubjectAccess({
    actor: params.actor,
    patientId: params.patientId,
    action: "PATIENT_BASELINE_READ",
    ...(params.requestedPurpose
      ? { requestedPurpose: params.requestedPurpose }
      : {}),
    requestId: params.requestId,
    now,
    prisma,
  });

  const allowedSet = new Set<BaselineHealthCategory>(
    auth.allowedBaselineCategories,
  );

  return withUserAccountTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PATIENT",
      requestId: params.requestId,
    },
    async (tx) => {
      const [patient, baseline] = await Promise.all([
        tx.patientProfile.findUnique({
          where: { id: params.patientId },
          select: { id: true, bloodGroup: true },
        }),
        tx.patientBaselineProfile.findUnique({
          where: { patientId: params.patientId },
        }),
      ]);

      return {
        patientId: params.patientId,
        provenanceLabel: "PATIENT_REPORTED_UNVERIFIED" as const,
        clinicianVerified: false as const,
        allowedCategories: auth.allowedBaselineCategories,
        bloodGroup: allowedSet.has("BLOOD_GROUP")
          ? {
              value: patient?.bloodGroup ?? "UNKNOWN",
              status: baseline?.bloodGroupStatus ?? "UNKNOWN",
            }
          : { redactedByConsent: true as const },
        allergies: allowedSet.has("ALLERGIES")
          ? {
              status: baseline?.allergiesStatus ?? "UNKNOWN",
              summary: baseline?.allergiesSummary ?? null,
            }
          : { redactedByConsent: true as const },
        conditions: allowedSet.has("CONDITIONS")
          ? {
              status: baseline?.conditionsStatus ?? "UNKNOWN",
              summary: baseline?.chronicConditionsSummary ?? null,
            }
          : { redactedByConsent: true as const },
        medications: allowedSet.has("MEDICATIONS")
          ? {
              status: baseline?.medicationsStatus ?? "UNKNOWN",
              summary: baseline?.currentMedicationsSummary ?? null,
            }
          : { redactedByConsent: true as const },
        emergencyNotes: allowedSet.has("EMERGENCY_NOTES")
          ? {
              status: baseline?.notesStatus ?? "UNKNOWN",
              summary: baseline?.emergencyNotes ?? null,
            }
          : { redactedByConsent: true as const },
        lastReviewedAt: baseline?.lastReviewedAt ?? null,
      };
    },
  );
}

export async function listBaselineHealthHistory(params: {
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
    action: "PATIENT_BASELINE_WRITE",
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
      tx.patientBaselineHistoryEvent.findMany({
        where: { patientId: params.patientId },
        orderBy: { occurredAt: "desc" },
        take: 50,
      }),
  );
}

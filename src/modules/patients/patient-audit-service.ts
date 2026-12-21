import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { PrismaClient } from "@/generated/prisma/client";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  type TenantTransactionClient,
} from "@/platform/db/tenant-context";

export type PatientAuditOutcome = "ALLOWED" | "DENIED";

export interface PatientAccessAuditInput {
  readonly patientId: string;
  readonly actorUserId: string;
  readonly action: string;
  readonly outcome: PatientAuditOutcome;
  readonly reasonCode: string;
  readonly requestId: string;
  readonly metadata?: Record<string, string | number | boolean | null>;
}

const FORBIDDEN_METADATA_KEYS = new Set([
  "rawToken",
  "token",
  "password",
  "allergiesSummary",
  "chronicConditionsSummary",
  "currentMedicationsSummary",
  "emergencyNotes",
  "phone",
  "addressLine",
]);

function sanitizeAuditMetadata(
  metadata: Record<string, string | number | boolean | null> | undefined,
): Prisma.InputJsonValue {
  if (!metadata) return {};
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!FORBIDDEN_METADATA_KEYS.has(key)) {
      clean[key] = value;
    }
  }
  return clean;
}

/**
 * Appends an immutable record to `patient_access_audit_events` within the
 * active transaction. Never stores medical details or raw tokens.
 */
export async function writePatientAccessAuditInTx(
  tx: TenantTransactionClient,
  input: PatientAccessAuditInput,
): Promise<void> {
  await tx.patientAccessAuditEvent.create({
    data: {
      patientId: input.patientId,
      actorUserId: input.actorUserId,
      action: input.action.slice(0, 80),
      outcome: input.outcome,
      reasonCode: input.reasonCode.slice(0, 80),
      requestId: input.requestId.slice(0, 128),
      metadata: sanitizeAuditMetadata(input.metadata),
    },
  });
}

/**
 * Persists a DENIED patient access audit event in an independent transaction
 * so authorization denials survive outer business transaction rollbacks.
 */
export async function recordDeniedPatientAccessAudit(params: {
  readonly patientId: string;
  readonly actorUserId: string;
  readonly action: string;
  readonly reasonCode: string;
  readonly requestId: string;
  readonly metadata?: Record<string, string | number | boolean | null>;
  readonly prisma?: PrismaClient;
}): Promise<void> {
  const prisma = params.prisma ?? getPrismaClient();
  try {
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actorUserId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const exists = await tx.patientProfile.findUnique({
          where: { id: params.patientId },
          select: { id: true },
        });
        if (!exists) return;
        await writePatientAccessAuditInTx(tx, {
          patientId: params.patientId,
          actorUserId: params.actorUserId,
          action: params.action,
          outcome: "DENIED",
          reasonCode: params.reasonCode,
          requestId: params.requestId,
          ...(params.metadata ? { metadata: params.metadata } : {}),
        });
      },
    );
  } catch {
    // Best-effort out-of-band denial logging must never mask the primary AuthorizationError.
  }
}

/**
 * Lists append-only access audit history for an authorized patient subject
 * (paginated). Never returns medical content or raw tokens.
 */
export async function listPatientAccessHistory(params: {
  readonly patientId: string;
  readonly actorUserId: string;
  readonly limit?: number;
  readonly offset?: number;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const take = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const skip = Math.max(params.offset ?? 0, 0);

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actorUserId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.patientAccessAuditEvent.findMany({
        where: { patientId: params.patientId },
        select: {
          id: true,
          patientId: true,
          actorUserId: true,
          action: true,
          outcome: true,
          reasonCode: true,
          requestId: true,
          metadata: true,
          occurredAt: true,
        },
        orderBy: { occurredAt: "desc" },
        take,
        skip,
      }),
  );
}

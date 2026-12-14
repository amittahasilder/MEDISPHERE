import "server-only";
import crypto from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import type { TenantTransactionClient } from "@/platform/db/tenant-context";
import { ConflictError } from "@/platform/errors";

function canonicalizeValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    const normalized: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      normalized[k] = canonicalizeValue(v);
    }
    return normalized;
  }
  return value;
}

export function computeBillingPayloadHash(payload: unknown): string {
  const canonicalJson = JSON.stringify(canonicalizeValue(payload));
  return crypto.createHash("sha256").update(canonicalJson).digest("hex");
}

export type IdempotencyAcquisition<T> =
  | { readonly state: "NEW"; readonly recordId: string }
  | { readonly state: "REPLAY"; readonly snapshot: T };

/**
 * Concurrency-safe persistent idempotency guard (`idempotency_keys` table).
 * Rejects reusing the same key with a different semantic payload (`ConflictError`).
 */
export async function acquireBillingIdempotencyInTx<T>(
  tx: TenantTransactionClient,
  params: {
    readonly scope: string;
    readonly ownerKey: string;
    readonly idempotencyKey: string;
    readonly tenantId: string | null;
    readonly payload: unknown;
    readonly ttlHours?: number;
  },
): Promise<IdempotencyAcquisition<T>> {
  const payloadHash = computeBillingPayloadHash(params.payload);
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + (params.ttlHours ?? 24) * 60 * 60 * 1000,
  );

  const inserted = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO public.idempotency_keys (
      scope,
      owner_key,
      idempotency_key,
      tenant_id,
      payload_hash,
      response_status,
      expires_at,
      updated_at
    )
    VALUES (
      ${params.scope},
      ${params.ownerKey},
      ${params.idempotencyKey},
      ${params.tenantId}::uuid,
      ${payloadHash},
      'IN_PROGRESS',
      ${expiresAt},
      NOW()
    )
    ON CONFLICT ("scope", "owner_key", "idempotency_key") DO NOTHING
    RETURNING id::text
  `;

  if (inserted[0]) {
    return { state: "NEW", recordId: inserted[0].id };
  }

  const locked = await tx.$queryRaw<
    Array<{
      id: string;
      payload_hash: string;
      response_status: string;
      response_snapshot: unknown;
    }>
  >`
    SELECT id::text, payload_hash, response_status, response_snapshot
    FROM public.idempotency_keys
    WHERE scope = ${params.scope}
      AND owner_key = ${params.ownerKey}
      AND idempotency_key = ${params.idempotencyKey}
    FOR UPDATE
  `;

  const existing = locked[0];
  if (!existing) {
    throw new ConflictError("Idempotency record conflict; please retry.");
  }

  if (existing.payload_hash !== payloadHash) {
    throw new ConflictError(
      `Idempotency key "${params.idempotencyKey}" was already used with a different request payload.`,
    );
  }

  if (existing.response_status === "COMPLETED" && existing.response_snapshot) {
    return {
      state: "REPLAY",
      snapshot: existing.response_snapshot as T,
    };
  }

  throw new ConflictError(
    `Operation with idempotency key "${params.idempotencyKey}" is currently in progress.`,
  );
}

export async function completeBillingIdempotencyInTx(
  tx: TenantTransactionClient,
  params: {
    readonly recordId: string;
    readonly resourceType: string;
    readonly resourceId: string;
    readonly snapshot: Record<string, unknown>;
  },
): Promise<void> {
  await tx.billingIdempotencyRecord.update({
    where: { id: params.recordId },
    data: {
      responseStatus: "COMPLETED",
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      responseSnapshot: params.snapshot as Prisma.InputJsonValue,
    },
  });
}

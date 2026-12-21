import "server-only";
import crypto from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  acquireBillingIdempotencyInTx,
  completeBillingIdempotencyInTx,
} from "@/modules/billing";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import { RateLimitError, ValidationError } from "@/platform/errors";
import { serializeJsonSafe } from "@/platform/http/route-helpers";

export type PatientApiRateLimitAction =
  | "PATIENT_MUTATION"
  | "FAMILY_INVITE"
  | "CAREGIVER_INVITE"
  | "CONSENT_MUTATION"
  | "GUARDIAN_MUTATION"
  | "ADMIN_GUARDIAN_REVIEW";

interface RateLimitPolicy {
  readonly maxAttempts: number;
  readonly windowMs: number;
  readonly cooldownMs: number;
}

const PATIENT_API_RATE_LIMIT_POLICIES: Readonly<
  Record<PatientApiRateLimitAction, RateLimitPolicy>
> = Object.freeze({
  PATIENT_MUTATION: {
    maxAttempts: 60,
    windowMs: 10 * 60_000,
    cooldownMs: 5 * 60_000,
  },
  FAMILY_INVITE: {
    maxAttempts: 20,
    windowMs: 15 * 60_000,
    cooldownMs: 10 * 60_000,
  },
  CAREGIVER_INVITE: {
    maxAttempts: 20,
    windowMs: 15 * 60_000,
    cooldownMs: 10 * 60_000,
  },
  CONSENT_MUTATION: {
    maxAttempts: 40,
    windowMs: 10 * 60_000,
    cooldownMs: 5 * 60_000,
  },
  GUARDIAN_MUTATION: {
    maxAttempts: 30,
    windowMs: 15 * 60_000,
    cooldownMs: 10 * 60_000,
  },
  ADMIN_GUARDIAN_REVIEW: {
    maxAttempts: 60,
    windowMs: 10 * 60_000,
    cooldownMs: 5 * 60_000,
  },
});

function hashSubject(value: string): string {
  return crypto
    .createHash("sha256")
    .update(value.trim().toLowerCase())
    .digest("hex");
}

/**
 * Persistent PostgreSQL sliding-window rate limiter for patient/family APIs
 * backed by `auth_rate_limit_buckets`. Never stores raw PII in bucket keys.
 */
export async function enforcePatientApiRateLimit(params: {
  readonly action: PatientApiRateLimitAction;
  readonly actorUserId: string;
  readonly clientIp?: string | null;
  readonly prisma?: PrismaClient;
  readonly now?: Date;
}): Promise<void> {
  const prisma = params.prisma ?? getPrismaClient();
  const policy = PATIENT_API_RATE_LIMIT_POLICIES[params.action];
  const now = params.now ?? new Date();
  const bucketKey = `papi:${params.action}:${hashSubject(params.actorUserId)}`;

  const existing = await prisma.authRateLimitBucket.findUnique({
    where: { bucketKey },
  });

  if (existing?.blockedUntil && existing.blockedUntil.getTime() > now.getTime()) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.blockedUntil.getTime() - now.getTime()) / 1000),
    );
    throw new RateLimitError(retryAfterSeconds);
  }

  const windowExpired =
    !existing || now.getTime() - existing.windowStart.getTime() >= policy.windowMs;

  if (windowExpired) {
    await prisma.authRateLimitBucket.upsert({
      where: { bucketKey },
      create: {
        bucketKey,
        action: params.action,
        attemptCount: 1,
        windowStart: now,
        blockedUntil: null,
      },
      update: {
        attemptCount: 1,
        windowStart: now,
        blockedUntil: null,
      },
    });
    return;
  }

  const nextCount = existing.attemptCount + 1;
  if (nextCount > policy.maxAttempts) {
    const blockedUntil = new Date(now.getTime() + policy.cooldownMs);
    await prisma.authRateLimitBucket.update({
      where: { bucketKey },
      data: { attemptCount: nextCount, blockedUntil },
    });
    throw new RateLimitError(Math.max(1, Math.ceil(policy.cooldownMs / 1000)));
  }

  await prisma.authRateLimitBucket.update({
    where: { bucketKey },
    data: { attemptCount: nextCount },
  });
}

export function extractIdempotencyKey(headers: Headers): string | null {
  const raw = headers.get("idempotency-key")?.trim();
  if (!raw) return null;
  if (raw.length < 8 || raw.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(raw)) {
    throw new ValidationError(
      "Idempotency-Key header must be 8-128 characters using letters, numbers, '.', '_', ':', or '-'.",
    );
  }
  return raw;
}

/**
 * Executes a retryable mutation with optional persistent idempotency backed by
 * `public.idempotency_keys`. If no `Idempotency-Key` header is supplied, runs
 * `execute()` directly. If supplied, enforces payload-hash consistency and
 * returns the stored safe response snapshot on duplicate retries.
 */
export async function executeWithOptionalIdempotency<T>(params: {
  readonly scope: string;
  readonly actorUserId: string;
  readonly idempotencyKey: string | null;
  readonly requestId: string;
  readonly payload: unknown;
  readonly resourceType: string;
  readonly extractResourceId: (result: T) => string;
  readonly execute: () => Promise<T>;
  readonly prisma?: PrismaClient;
}): Promise<{ readonly data: T; readonly replayed: boolean }> {
  if (!params.idempotencyKey) {
    const data = await params.execute();
    return { data, replayed: false };
  }

  const prisma = params.prisma ?? getPrismaClient();
  const ownerKey = `user:${params.actorUserId}`;

  const acquired = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actorUserId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      acquireBillingIdempotencyInTx<T>(tx, {
        scope: params.scope,
        ownerKey,
        idempotencyKey: params.idempotencyKey!,
        tenantId: null,
        payload: params.payload,
      }),
  );

  if (acquired.state === "REPLAY") {
    return { data: acquired.snapshot, replayed: true };
  }

  try {
    const result = await params.execute();
    const safeSnapshot = serializeJsonSafe(result) as Record<string, unknown>;
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actorUserId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) =>
        completeBillingIdempotencyInTx(tx, {
          recordId: acquired.recordId,
          resourceType: params.resourceType,
          resourceId: params.extractResourceId(result),
          snapshot: safeSnapshot,
        }),
    );
    return { data: result, replayed: false };
  } catch (error) {
    // Release IN_PROGRESS lock on failure so legitimate retries after fixing input can succeed
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actorUserId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        await tx.billingIdempotencyRecord.deleteMany({
          where: { id: acquired.recordId, responseStatus: "IN_PROGRESS" },
        });
      },
    ).catch(() => {});
    throw error;
  }
}

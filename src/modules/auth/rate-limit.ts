import "server-only";
import crypto from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { getServerEnv, type ServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { RateLimitError } from "@/platform/errors";

export type AuthRateLimitAction =
  | "REGISTER"
  | "LOGIN"
  | "FORGOT_PASSWORD"
  | "RESEND_VERIFICATION"
  | "OTP_VERIFY"
  | "MFA_VERIFY";

export interface RateLimitPolicy {
  readonly maxAttempts: number;
  readonly windowMs: number;
  readonly cooldownMs: number;
}

/**
 * Temporary sliding-window abuse policies (NEVER permanent account lockouts).
 * Both account-level and IP-level buckets are enforced persistently in PostgreSQL.
 */
export const AUTH_RATE_LIMIT_POLICIES: Readonly<
  Record<
    AuthRateLimitAction,
    { readonly perAccount: RateLimitPolicy; readonly perIp: RateLimitPolicy }
  >
> = Object.freeze({
  REGISTER: {
    perAccount: { maxAttempts: 3, windowMs: 15 * 60_000, cooldownMs: 15 * 60_000 },
    perIp: { maxAttempts: 10, windowMs: 15 * 60_000, cooldownMs: 15 * 60_000 },
  },
  LOGIN: {
    perAccount: { maxAttempts: 5, windowMs: 15 * 60_000, cooldownMs: 10 * 60_000 },
    perIp: { maxAttempts: 20, windowMs: 15 * 60_000, cooldownMs: 10 * 60_000 },
  },
  FORGOT_PASSWORD: {
    perAccount: { maxAttempts: 3, windowMs: 15 * 60_000, cooldownMs: 15 * 60_000 },
    perIp: { maxAttempts: 10, windowMs: 15 * 60_000, cooldownMs: 15 * 60_000 },
  },
  RESEND_VERIFICATION: {
    perAccount: { maxAttempts: 3, windowMs: 15 * 60_000, cooldownMs: 15 * 60_000 },
    perIp: { maxAttempts: 10, windowMs: 15 * 60_000, cooldownMs: 15 * 60_000 },
  },
  OTP_VERIFY: {
    perAccount: { maxAttempts: 5, windowMs: 10 * 60_000, cooldownMs: 10 * 60_000 },
    perIp: { maxAttempts: 15, windowMs: 10 * 60_000, cooldownMs: 10 * 60_000 },
  },
  MFA_VERIFY: {
    perAccount: { maxAttempts: 5, windowMs: 10 * 60_000, cooldownMs: 10 * 60_000 },
    perIp: { maxAttempts: 15, windowMs: 10 * 60_000, cooldownMs: 10 * 60_000 },
  },
});

/**
 * Extracts a client IP ONLY from trusted proxy headers when `TRUST_PROXY_HEADERS=true`.
 * Never blindly trusts spoofable `X-Forwarded-For` / `X-Real-IP` headers by default.
 */
export function extractTrustedClientIp(
  headers: Headers | null | undefined,
  env: ServerEnv = getServerEnv(),
): string {
  if (!headers || !env.TRUST_PROXY_HEADERS) {
    return "untrusted-direct-client";
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && /^[a-fA-F0-9:.]{3,45}$/.test(first)) {
      return first;
    }
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && /^[a-fA-F0-9:.]{3,45}$/.test(realIp)) {
    return realIp;
  }

  return "untrusted-direct-client";
}

export function hashRateLimitSubject(value: string): string {
  return crypto
    .createHash("sha256")
    .update(value.trim().toLowerCase())
    .digest("hex");
}

async function consumeSingleBucket(
  prisma: PrismaClient,
  bucketKey: string,
  action: AuthRateLimitAction,
  policy: RateLimitPolicy,
  now: Date,
): Promise<{ readonly allowed: boolean; readonly retryAfterSeconds: number }> {
  const existing = await prisma.authRateLimitBucket.findUnique({
    where: { bucketKey },
  });

  if (existing?.blockedUntil && existing.blockedUntil.getTime() > now.getTime()) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((existing.blockedUntil.getTime() - now.getTime()) / 1000),
    );
    return { allowed: false, retryAfterSeconds };
  }

  const windowExpired =
    !existing || now.getTime() - existing.windowStart.getTime() >= policy.windowMs;

  if (windowExpired) {
    await prisma.authRateLimitBucket.upsert({
      where: { bucketKey },
      create: {
        bucketKey,
        action,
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
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const nextCount = existing.attemptCount + 1;
  if (nextCount > policy.maxAttempts) {
    const blockedUntil = new Date(now.getTime() + policy.cooldownMs);
    await prisma.authRateLimitBucket.update({
      where: { bucketKey },
      data: {
        attemptCount: nextCount,
        blockedUntil,
      },
    });
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(policy.cooldownMs / 1000)),
    };
  }

  await prisma.authRateLimitBucket.update({
    where: { bucketKey },
    data: {
      attemptCount: nextCount,
    },
  });

  return { allowed: true, retryAfterSeconds: 0 };
}

export interface EnforceRateLimitParams {
  readonly action: AuthRateLimitAction;
  readonly accountIdentifier?: string | null;
  readonly clientIp?: string | null;
  readonly prisma?: PrismaClient;
  readonly now?: Date;
}

/**
 * Enforces persistent PostgreSQL rate limiting across BOTH account-level and
 * IP-level buckets. Throws `RateLimitError` (429) on threshold breach.
 */
export async function enforceAuthRateLimit(
  params: EnforceRateLimitParams,
): Promise<void> {
  const prisma = params.prisma ?? getPrismaClient();
  const policy = AUTH_RATE_LIMIT_POLICIES[params.action];
  const now = params.now ?? new Date();

  if (params.accountIdentifier && params.accountIdentifier.trim().length > 0) {
    const accountKey = `acct:${params.action}:${hashRateLimitSubject(params.accountIdentifier)}`;
    const accountCheck = await consumeSingleBucket(
      prisma,
      accountKey,
      params.action,
      policy.perAccount,
      now,
    );
    if (!accountCheck.allowed) {
      throw new RateLimitError(accountCheck.retryAfterSeconds);
    }
  }

  if (
    params.clientIp &&
    params.clientIp.trim().length > 0 &&
    params.clientIp !== "untrusted-direct-client"
  ) {
    const ipKey = `ip:${params.action}:${hashRateLimitSubject(params.clientIp)}`;
    const ipCheck = await consumeSingleBucket(
      prisma,
      ipKey,
      params.action,
      policy.perIp,
      now,
    );
    if (!ipCheck.allowed) {
      throw new RateLimitError(ipCheck.retryAfterSeconds);
    }
  }
}

/**
 * Resets an account-level rate-limit bucket after a verified successful login
 * so legitimate users are never penalized by prior typos.
 */
export async function clearAccountRateLimit(
  action: AuthRateLimitAction,
  accountIdentifier: string,
  prisma: PrismaClient = getPrismaClient(),
): Promise<void> {
  const accountKey = `acct:${action}:${hashRateLimitSubject(accountIdentifier)}`;
  await prisma.authRateLimitBucket
    .deleteMany({ where: { bucketKey: accountKey } })
    .catch(() => {});
}

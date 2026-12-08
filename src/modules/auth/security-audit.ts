import "server-only";
import crypto from "node:crypto";
import type {
  AuditEventCategory,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  type TenantTransactionClient,
} from "@/platform/db/tenant-context";
import { getLogger, sanitizeForLog } from "@/platform/logging";

/**
 * Fixed deterministic UUID representing the MediSphere authentication subsystem
 * when recording unauthenticated or pre-login audit events into `audit_events`.
 */
export const SYSTEM_AUTH_ACTOR_ID = "00000000-0000-4000-8000-000000000001";

export type AuthSecurityEventType =
  | "REGISTRATION"
  | "DUPLICATE_REGISTRATION_ATTEMPT"
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_MFA_CHALLENGE"
  | "LOGOUT"
  | "EMAIL_VERIFIED"
  | "EMAIL_VERIFICATION_RESENT"
  | "PASSWORD_RESET_REQUESTED"
  | "PASSWORD_RESET_COMPLETED"
  | "PASSWORD_CHANGED"
  | "SESSION_REVOKED"
  | "OTHER_SESSIONS_REVOKED"
  | "MFA_ENROLLED"
  | "MFA_VERIFIED"
  | "MFA_FAILED"
  | "MFA_DISABLED"
  | "MFA_BACKUP_CODES_ROTATED"
  | "ACCOUNT_SUSPENDED"
  | "PRIVILEGED_ACCESS_DENIED"
  | "PRIVILEGED_ACCESS_GRANTED"
  | "PLATFORM_ADMIN_BOOTSTRAPPED"
  | "PLATFORM_ROLE_ASSIGNED"
  | "PLATFORM_ROLE_REVOKED"
  | "ORG_APPLICATION_SUBMITTED"
  | "ORG_APPLICATION_INFO_REQUESTED"
  | "ORG_APPROVED"
  | "ORG_REJECTED"
  | "ORG_SUSPENDED"
  | "ORG_REACTIVATED"
  | "ORG_BRANCH_CREATED"
  | "ORG_BRANCH_UPDATED"
  | "ORG_SETTING_UPDATED"
  | "ORG_MEMBER_INVITED"
  | "ORG_INVITATION_ACCEPTED"
  | "ORG_INVITATION_REJECTED"
  | "ORG_INVITATION_REVOKED"
  | "ORG_INVITATION_RESENT"
  | "ORG_MEMBER_ROLE_CHANGED"
  | "ORG_MEMBER_SUSPENDED"
  | "ORG_MEMBER_REACTIVATED"
  | "ORG_MEMBER_REMOVED"
  | "ORG_OWNERSHIP_TRANSFERRED"
  | "WORKSPACE_SWITCHED"
  | "DOCTOR_APPLICATION_SUBMITTED"
  | "DOCTOR_INFO_REQUESTED"
  | "DOCTOR_VERIFIED"
  | "DOCTOR_REJECTED"
  | "DOCTOR_SUSPENDED"
  | "DOCTOR_REVOKED";

export type SecuritySeverity = "INFO" | "WARNING" | "HIGH" | "CRITICAL";

const FORBIDDEN_METADATA_KEY_PATTERN =
  /pass(word)?|otp|token|cookie|secret|backup|recovery|code|auth(orization)?|key|nid|national_?id|diagnosis|prescription|clinical|medical|patient/i;

export function sanitizeAuditMetadata(
  input?: Readonly<Record<string, string | number | boolean | null | undefined>>,
): Record<string, string | number | boolean | null> {
  const safe: Record<string, string | number | boolean | null> = {};
  if (!input) return safe;

  for (const [key, value] of Object.entries(input)) {
    if (FORBIDDEN_METADATA_KEY_PATTERN.test(key)) {
      continue;
    }
    if (value === undefined) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      safe[key] =
        typeof value === "string"
          ? String(sanitizeForLog(value)).slice(0, 256)
          : value;
    }
  }
  return safe;
}

function hashIp(ip: string | null | undefined): string | null {
  if (!ip || ip === "untrusted-direct-client") return null;
  return crypto.createHash("sha256").update(ip).digest("hex");
}

function resolveAuditCategory(
  eventType: AuthSecurityEventType,
  explicitCategory?: AuditEventCategory,
): AuditEventCategory {
  if (explicitCategory) return explicitCategory;
  if (
    eventType === "PRIVILEGED_ACCESS_DENIED" ||
    eventType === "PRIVILEGED_ACCESS_GRANTED" ||
    eventType === "WORKSPACE_SWITCHED"
  ) {
    return "AUTHORIZATION";
  }
  if (eventType.startsWith("DOCTOR_")) {
    return "DOCTOR_VERIFICATION";
  }
  if (
    eventType.startsWith("ORG_") ||
    eventType.startsWith("PLATFORM_")
  ) {
    return "ADMINISTRATION";
  }
  return "AUTHENTICATION";
}

export interface RecordAuthSecurityEventInput {
  readonly eventType: AuthSecurityEventType;
  readonly category?: AuditEventCategory;
  readonly severity?: SecuritySeverity;
  readonly userId?: string | null;
  readonly tenantId?: string | null;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly actorScope?: string;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly metadata?: Readonly<
    Record<string, string | number | boolean | null | undefined>
  >;
  readonly prisma?: PrismaClient;
}

/**
 * Atomic dual-write helper to be called INSIDE an already-open RLS transaction
 * so state changes and immutable audit/security records commit or roll back together.
 */
export async function writeSecurityAuditInTransaction(
  tx: TenantTransactionClient,
  input: Omit<RecordAuthSecurityEventInput, "prisma">,
): Promise<void> {
  const safeMeta = sanitizeAuditMetadata(input.metadata);
  const ipHash = hashIp(input.clientIp);
  const safeUserAgent = input.userAgent?.slice(0, 512) ?? null;
  const severity = input.severity ?? "INFO";
  const auditCategory = resolveAuditCategory(input.eventType, input.category);

  await tx.securityEvent.create({
    data: {
      userId: input.userId ?? null,
      eventType: input.eventType,
      severity,
      ipHash,
      userAgent: safeUserAgent,
      requestId: input.requestId,
      metadata: safeMeta as Prisma.InputJsonValue,
    },
  });

  await tx.auditEvent.create({
    data: {
      category: auditCategory,
      action: input.eventType,
      actorUserId: input.userId ?? SYSTEM_AUTH_ACTOR_ID,
      actorScope: input.actorScope ?? "SYSTEM",
      tenantId: input.tenantId ?? null,
      targetType: input.targetType ?? "user_identity",
      targetId: input.targetId ?? input.userId ?? "anonymous",
      requestId: input.requestId,
      metadata: safeMeta as Prisma.InputJsonValue,
    },
  });
}

/**
 * Dual-writes sanitized, immutable security events into BOTH `security_events`
 * and `audit_events` (respecting existing `audit_events` FORCE RLS via
 * `withPlatformSystemTransaction`). Never stores passwords, OTPs, reset tokens,
 * invitation tokens, OAuth tokens, cookies, MFA secrets, recovery codes, or clinical PHI.
 */
export async function recordAuthSecurityEvent(
  input: RecordAuthSecurityEventInput,
): Promise<void> {
  const logger = getLogger("modules.auth.audit");
  const prisma = input.prisma ?? getPrismaClient();

  try {
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: input.userId ?? SYSTEM_AUTH_ACTOR_ID,
        actorScope: "SYSTEM",
        requestId: input.requestId,
      },
      async (tx) => {
        await writeSecurityAuditInTransaction(tx, input);
      },
    );
  } catch (error) {
    logger.error(
      {
        eventType: input.eventType,
        requestId: input.requestId,
        err: sanitizeForLog(error),
      },
      "Failed to persist auth security audit event",
    );
  }
}

import "server-only";
import type {
  AccountLifecycleStatus,
  DoctorVerificationStatus,
  PlatformAdminRole,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  getAuth,
  RECENT_AUTH_WINDOW_SECONDS,
  recordAuthSecurityEvent,
  type MediSphereAuthInstance,
} from "@/modules/auth";
import { getPrismaClient } from "@/platform/db/prisma";
import { AuthenticationError, AuthorizationError } from "@/platform/errors";
import type { UserId } from "@/types/common";

export interface VerifiedAuthActor {
  readonly userId: UserId;
  readonly email: string;
  readonly name: string;
  readonly emailVerified: boolean;
  readonly accountStatus: AccountLifecycleStatus;
  readonly platformRole: PlatformAdminRole;
  readonly twoFactorEnabled: boolean;
  readonly mfaEnforced: boolean;
  readonly doctorVerificationStatus: DoctorVerificationStatus | null;
  readonly sessionId: string;
  readonly sessionCreatedAt: Date;
  readonly sessionExpiresAt: Date;
  readonly sessionMfaVerifiedAt: Date | null;
}

export interface ResolveActorOptions {
  readonly auth?: MediSphereAuthInstance;
  readonly prisma?: PrismaClient;
}

/**
 * Validates the incoming request's database-backed session directly against PostgreSQL.
 * Never trusts client-supplied roles, user IDs, organization IDs, or stale cookie caches.
 * Immediately rejects expired, revoked, or missing sessions.
 */
export async function resolveAuthenticatedActor(
  headers: Headers,
  options: ResolveActorOptions = {},
): Promise<VerifiedAuthActor | null> {
  const auth = options.auth ?? getAuth();
  const prisma = options.prisma ?? getPrismaClient();

  const sessionResult = await auth.api.getSession({ headers });
  if (!sessionResult?.session?.id || !sessionResult?.user?.id) {
    return null;
  }

  const dbSession = await prisma.session.findUnique({
    where: { id: sessionResult.session.id },
    include: {
      user: {
        include: {
          doctorApplication: {
            select: { verificationStatus: true },
          },
        },
      },
    },
  });

  if (!dbSession || !dbSession.user) {
    return null;
  }

  const now = Date.now();
  if (dbSession.revokedAt !== null || dbSession.expiresAt.getTime() <= now) {
    return null;
  }

  return Object.freeze({
    userId: dbSession.user.id as UserId,
    email: dbSession.user.email,
    name: dbSession.user.name,
    emailVerified: dbSession.user.emailVerified,
    accountStatus: dbSession.user.accountStatus,
    platformRole: dbSession.user.platformRole,
    twoFactorEnabled: dbSession.user.twoFactorEnabled,
    mfaEnforced: dbSession.user.mfaEnforced,
    doctorVerificationStatus:
      dbSession.user.doctorApplication?.verificationStatus ?? null,
    sessionId: dbSession.id,
    sessionCreatedAt: dbSession.createdAt,
    sessionExpiresAt: dbSession.expiresAt,
    sessionMfaVerifiedAt: dbSession.mfaVerifiedAt,
  });
}

/**
 * Requires a valid, non-expired, non-revoked server-verified database session.
 */
export async function requireAuthenticatedActor(
  headers: Headers,
  options: ResolveActorOptions = {},
): Promise<VerifiedAuthActor> {
  const actor = await resolveAuthenticatedActor(headers, options);
  if (!actor) {
    throw new AuthenticationError(
      "Authentication is required. Please sign in to continue.",
    );
  }
  return actor;
}

/**
 * Denies access to suspended or deactivated accounts immediately on every check.
 */
export function requireActiveAccount(actor: VerifiedAuthActor): void {
  if (actor.accountStatus !== "ACTIVE") {
    throw new AuthorizationError(
      "Your account is not active and cannot access protected resources.",
    );
  }
}

/**
 * Requires verified email ownership before granting protected account access.
 */
export function requireVerifiedEmail(actor: VerifiedAuthActor): void {
  if (!actor.emailVerified) {
    throw new AuthorizationError(
      "Email verification is required before accessing protected resources.",
    );
  }
}

export function isRecentAuthenticationSatisfied(
  actor: VerifiedAuthActor,
  maxAgeSeconds = RECENT_AUTH_WINDOW_SECONDS,
  now = new Date(),
): boolean {
  const ageMs = now.getTime() - actor.sessionCreatedAt.getTime();
  return ageMs <= maxAgeSeconds * 1000;
}

/**
 * Requires recent authentication (default 10 minutes) for sensitive mutations
 * such as password changes, MFA disablement, or recovery code rotation.
 */
export function requireRecentAuthentication(
  actor: VerifiedAuthActor,
  maxAgeSeconds = RECENT_AUTH_WINDOW_SECONDS,
  now = new Date(),
): void {
  if (!isRecentAuthenticationSatisfied(actor, maxAgeSeconds, now)) {
    throw new AuthorizationError(
      "Recent authentication is required for this sensitive action. Please sign in again.",
    );
  }
}

/**
 * Enforces multi-factor authentication on BOTH account enrollment (`twoFactorEnabled`)
 * AND the current database session (`sessionMfaVerifiedAt !== null`), preventing
 * bypass via OAuth login, alternate routes, or unverified direct sessions.
 */
export function requireMfa(actor: VerifiedAuthActor): void {
  if (!actor.twoFactorEnabled || actor.sessionMfaVerifiedAt === null) {
    throw new AuthorizationError(
      "Multi-factor authentication (MFA) verification is required for this action.",
    );
  }
}

/**
 * Standard guard stack for authenticated user account endpoints.
 */
export async function requireVerifiedActiveActor(
  headers: Headers,
  options: ResolveActorOptions = {},
): Promise<VerifiedAuthActor> {
  const actor = await requireAuthenticatedActor(headers, options);
  requireActiveAccount(actor);
  requireVerifiedEmail(actor);
  return actor;
}

const DEFAULT_ADMIN_ROLES: readonly PlatformAdminRole[] = Object.freeze([
  "PLATFORM_ADMIN",
  "COMPLIANCE_ADMIN",
  "FINANCE_ADMIN",
  "SUPPORT_AGENT",
]);

/**
 * Deny-by-default privileged platform administration guard.
 * Requires active account, verified email, enrolled & session-verified MFA,
 * and an explicit non-NONE platform admin role.
 */
export async function requirePlatformAdmin(
  actor: VerifiedAuthActor,
  params: {
    readonly allowedRoles?: readonly PlatformAdminRole[];
    readonly requestId: string;
    readonly prisma?: PrismaClient;
  },
): Promise<void> {
  const allowed = params.allowedRoles ?? DEFAULT_ADMIN_ROLES;

  try {
    requireActiveAccount(actor);
    requireVerifiedEmail(actor);

    if (actor.platformRole === "NONE" || !allowed.includes(actor.platformRole)) {
      throw new AuthorizationError(
        "Platform administrator authorization is required.",
      );
    }

    requireMfa(actor);
  } catch (error) {
    await recordAuthSecurityEvent({
      eventType: "PRIVILEGED_ACCESS_DENIED",
      severity: "HIGH",
      userId: actor.userId,
      requestId: params.requestId,
      metadata: {
        requiredScope: "PLATFORM_ADMIN",
        actualRole: actor.platformRole,
        mfaVerified: actor.sessionMfaVerifiedAt !== null,
      },
      ...(params.prisma ? { prisma: params.prisma } : {}),
    });
    throw error;
  }

  await recordAuthSecurityEvent({
    eventType: "PRIVILEGED_ACCESS_GRANTED",
    severity: "INFO",
    userId: actor.userId,
    requestId: params.requestId,
    metadata: {
      grantedRole: actor.platformRole,
    },
    ...(params.prisma ? { prisma: params.prisma } : {}),
  });
}

/**
 * Deny-by-default future clinical privilege gate.
 * Proves that unverified doctor applications (`UNVERIFIED`, `PENDING_REVIEW`, etc.)
 * and commercial subscriptions NEVER confer clinical privileges.
 */
export function requireVerifiedDoctorClinicalPrivilege(
  actor: VerifiedAuthActor,
): void {
  requireActiveAccount(actor);
  requireVerifiedEmail(actor);
  if (actor.doctorVerificationStatus !== "VERIFIED") {
    throw new AuthorizationError(
      "Verified healthcare professional credentials are required for clinical privileges.",
    );
  }
  requireMfa(actor);
}

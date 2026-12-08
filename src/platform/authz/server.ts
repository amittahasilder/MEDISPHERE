import "server-only";
import type {
  AccountLifecycleStatus,
  DoctorVerificationStatus,
  OrganizationLifecycleStatus,
  OrganizationRoleCode,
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
import {
  withSelfMembershipLookupTransaction,
  withTenantTransaction,
  type TenantTransactionClient,
  type TenantTransactionOptions,
} from "@/platform/db/tenant-context";
import { AuthenticationError, AuthorizationError } from "@/platform/errors";
import type { BranchId, OrganizationId, UserId } from "@/types/common";
import {
  hasOrganizationPermission,
  hasPlatformPermission,
  isActiveOperationalOrganizationRole,
  type OrganizationPermission,
  type PlatformPermission,
} from "./permissions";

export interface VerifiedAuthActor {
  readonly userId: UserId;
  readonly email: string;
  readonly name: string;
  readonly emailVerified: boolean;
  readonly accountStatus: AccountLifecycleStatus;
  readonly platformRole: PlatformAdminRole;
  readonly platformRoles: readonly PlatformAdminRole[];
  readonly twoFactorEnabled: boolean;
  readonly mfaEnforced: boolean;
  readonly doctorVerificationStatus: DoctorVerificationStatus | null;
  readonly sessionId: string;
  readonly sessionCreatedAt: Date;
  readonly sessionExpiresAt: Date;
  readonly sessionMfaVerifiedAt: Date | null;
  readonly activeOrganizationId: OrganizationId | null;
  readonly activeBranchId: BranchId | null;
}

export interface VerifiedOrganizationContext {
  readonly organizationId: OrganizationId;
  readonly tenantId: OrganizationId;
  readonly organizationSlug: string;
  readonly organizationName: string;
  readonly organizationStatus: OrganizationLifecycleStatus;
  readonly memberId: string;
  readonly role: OrganizationRoleCode;
  readonly assignedBranchId: BranchId | null;
  readonly activeBranchId: BranchId | null;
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
          platformRoleAssignments: {
            where: { revokedAt: null },
            select: { role: true },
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

  const assignedRoles = new Set<PlatformAdminRole>();
  if (dbSession.user.platformRole !== "NONE") {
    assignedRoles.add(dbSession.user.platformRole);
  }
  for (const assignment of dbSession.user.platformRoleAssignments) {
    if (assignment.role !== "NONE") {
      assignedRoles.add(assignment.role);
    }
  }

  return Object.freeze({
    userId: dbSession.user.id as UserId,
    email: dbSession.user.email,
    name: dbSession.user.name,
    emailVerified: dbSession.user.emailVerified,
    accountStatus: dbSession.user.accountStatus,
    platformRole: dbSession.user.platformRole,
    platformRoles: Object.freeze(Array.from(assignedRoles)),
    twoFactorEnabled: dbSession.user.twoFactorEnabled,
    mfaEnforced: dbSession.user.mfaEnforced,
    doctorVerificationStatus:
      dbSession.user.doctorApplication?.verificationStatus ?? null,
    sessionId: dbSession.id,
    sessionCreatedAt: dbSession.createdAt,
    sessionExpiresAt: dbSession.expiresAt,
    sessionMfaVerifiedAt: dbSession.mfaVerifiedAt,
    activeOrganizationId:
      (dbSession.activeOrganizationId as OrganizationId | null) ?? null,
    activeBranchId: (dbSession.activeBranchId as BranchId | null) ?? null,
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
 * such as password changes, MFA disablement, recovery code rotation, role changes,
 * compliance approvals, or organization ownership transfers.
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
  "SUPER_ADMIN",
  "PLATFORM_ADMIN",
  "COMPLIANCE_ADMIN",
  "FINANCE_ADMIN",
  "SUPPORT_AGENT",
  "CONTENT_MODERATOR",
]);

/**
 * Deny-by-default privileged platform permission guard backed by the centralized
 * `PLATFORM_ROLE_PERMISSIONS` matrix. Enforces active account, verified email,
 * MFA enrollment + current-session MFA verification, and optional recent auth.
 */
export async function requirePlatformPermission(
  actor: VerifiedAuthActor,
  permission: PlatformPermission,
  params: {
    readonly requestId: string;
    readonly requireRecentAuth?: boolean;
    readonly prisma?: PrismaClient;
  },
): Promise<void> {
  try {
    requireActiveAccount(actor);
    requireVerifiedEmail(actor);

    if (
      actor.platformRoles.length === 0 ||
      !hasPlatformPermission(actor.platformRoles, permission)
    ) {
      throw new AuthorizationError(
        "Platform administrator permission is required for this operation.",
      );
    }

    requireMfa(actor);
    if (params.requireRecentAuth) {
      requireRecentAuthentication(actor);
    }
  } catch (error) {
    await recordAuthSecurityEvent({
      eventType: "PRIVILEGED_ACCESS_DENIED",
      severity: "HIGH",
      userId: actor.userId,
      requestId: params.requestId,
      metadata: {
        requiredScope: "PLATFORM_PERMISSION",
        permission,
        actualRoles: actor.platformRoles.join(",") || "NONE",
        mfaVerified: actor.sessionMfaVerifiedAt !== null,
      },
      ...(params.prisma ? { prisma: params.prisma } : {}),
    });
    throw error;
  }
}

/**
 * Backward-compatible STEP 04 platform administrator gate (now multi-role aware).
 */
export async function requirePlatformAdmin(
  actor: VerifiedAuthActor,
  params: {
    readonly allowedRoles?: readonly PlatformAdminRole[];
    readonly requestId: string;
    readonly requireRecentAuth?: boolean;
    readonly prisma?: PrismaClient;
  },
): Promise<void> {
  const allowed = params.allowedRoles ?? DEFAULT_ADMIN_ROLES;

  try {
    requireActiveAccount(actor);
    requireVerifiedEmail(actor);

    const hasAllowedRole = actor.platformRoles.some((r) => allowed.includes(r));
    if (!hasAllowedRole) {
      throw new AuthorizationError(
        "Platform administrator authorization is required.",
      );
    }

    requireMfa(actor);
    if (params.requireRecentAuth) {
      requireRecentAuthentication(actor);
    }
  } catch (error) {
    await recordAuthSecurityEvent({
      eventType: "PRIVILEGED_ACCESS_DENIED",
      severity: "HIGH",
      userId: actor.userId,
      requestId: params.requestId,
      metadata: {
        requiredScope: "PLATFORM_ADMIN",
        actualRole: actor.platformRoles.join(",") || "NONE",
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
      grantedRole: actor.platformRoles.join(",") || actor.platformRole,
    },
    ...(params.prisma ? { prisma: params.prisma } : {}),
  });
}

/**
 * Live-verifies an actor's organization membership and organization lifecycle status
 * directly against PostgreSQL using the narrow `SELF_MEMBERSHIP_LOOKUP` RLS scope.
 *
 * Security Invariants:
 * - Stored `session.activeOrganizationId` is treated ONLY as a selection, NEVER proof of access.
 * - Immediately denies access if membership is missing/suspended/removed, if organization
 *   is not ACTIVE, or if the role is an inactive reserved future role.
 * - Never relies on client-supplied role claims or bypasses PostgreSQL RLS.
 */
export async function resolveVerifiedOrganizationContext(
  actor: VerifiedAuthActor,
  params: {
    readonly organizationId?: string | null;
    readonly requestId: string;
    readonly prisma?: PrismaClient;
  },
): Promise<VerifiedOrganizationContext> {
  requireActiveAccount(actor);
  requireVerifiedEmail(actor);

  const targetOrganizationId =
    params.organizationId ?? actor.activeOrganizationId;
  if (!targetOrganizationId) {
    throw new AuthorizationError(
      "No active organization workspace selected. Please switch into an authorized organization first.",
    );
  }

  const prisma = params.prisma ?? getPrismaClient();

  const membership = await withSelfMembershipLookupTransaction(
    prisma,
    {
      actorUserId: actor.userId,
      requestId: params.requestId,
    },
    async (tx) =>
      tx.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: targetOrganizationId,
            userId: actor.userId,
          },
        },
        include: {
          organization: true,
        },
      }),
  );

  if (!membership || membership.status !== "ACTIVE") {
    throw new AuthorizationError(
      "You do not hold an active membership in this organization.",
    );
  }

  if (
    !membership.organization ||
    membership.organization.status !== "ACTIVE"
  ) {
    throw new AuthorizationError(
      "This organization workspace is not currently active.",
    );
  }

  if (!isActiveOperationalOrganizationRole(membership.role)) {
    throw new AuthorizationError(
      "Your assigned organization role does not currently have operational access.",
    );
  }

  if (membership.tenantId !== membership.organization.tenantWorkspaceId) {
    throw new AuthorizationError(
      "Organization tenant integrity verification failed.",
    );
  }

  // If member is pinned to a specific branch, enforce that branch strictly.
  // Otherwise honor session activeBranchId only if this org is currently active on session.
  const effectiveActiveBranchId =
    membership.assignedBranchId !== null
      ? (membership.assignedBranchId as BranchId)
      : actor.activeOrganizationId === membership.organizationId
        ? actor.activeBranchId
        : null;

  return Object.freeze({
    organizationId: membership.organizationId as OrganizationId,
    tenantId: membership.tenantId as OrganizationId,
    organizationSlug: membership.organization.slug,
    organizationName: membership.organization.name,
    organizationStatus: membership.organization.status,
    memberId: membership.id,
    role: membership.role,
    assignedBranchId: (membership.assignedBranchId as BranchId | null) ?? null,
    activeBranchId: effectiveActiveBranchId,
  });
}

/**
 * Centralized deny-by-default organization permission & branch-scope guard.
 * Revalidates live membership, org status, centralized permission matrix,
 * optional branch restriction, MFA, and recent authentication on every request.
 */
export async function requireOrganizationPermission(
  actor: VerifiedAuthActor,
  permission: OrganizationPermission,
  params: {
    readonly organizationId?: string | null;
    readonly targetBranchId?: string | null;
    readonly requireMfa?: boolean;
    readonly requireRecentAuth?: boolean;
    readonly requestId: string;
    readonly prisma?: PrismaClient;
  },
): Promise<VerifiedOrganizationContext> {
  try {
    const context = await resolveVerifiedOrganizationContext(actor, {
      ...(params.organizationId !== undefined
        ? { organizationId: params.organizationId }
        : {}),
      requestId: params.requestId,
      ...(params.prisma ? { prisma: params.prisma } : {}),
    });

    if (!hasOrganizationPermission(context.role, permission)) {
      throw new AuthorizationError(
        "Your organization role does not have permission for this action.",
      );
    }

    if (
      params.targetBranchId &&
      context.assignedBranchId !== null &&
      context.assignedBranchId !== params.targetBranchId
    ) {
      throw new AuthorizationError(
        "Your organization membership is restricted to your assigned branch.",
      );
    }

    if (params.requireMfa) {
      requireMfa(actor);
    }

    if (params.requireRecentAuth) {
      requireRecentAuthentication(actor);
    }

    return context;
  } catch (error) {
    await recordAuthSecurityEvent({
      eventType: "PRIVILEGED_ACCESS_DENIED",
      severity: "HIGH",
      userId: actor.userId,
      requestId: params.requestId,
      metadata: {
        requiredScope: "ORGANIZATION_PERMISSION",
        permission,
        targetOrganizationId:
          params.organizationId ?? actor.activeOrganizationId ?? "none",
        targetBranchId: params.targetBranchId ?? "none",
      },
      ...(params.prisma ? { prisma: params.prisma } : {}),
    });
    throw error;
  }
}

/**
 * Executes an organization-scoped operation inside a PostgreSQL FORCE-RLS
 * `withTenantTransaction` derived strictly from server-verified live membership,
 * and re-verifies active membership & active organization INSIDE the transaction
 * to protect sensitive writes against concurrent membership revocation or org suspension.
 */
export async function withVerifiedOrganizationTransaction<T>(
  actor: VerifiedAuthActor,
  permission: OrganizationPermission,
  params: {
    readonly organizationId?: string | null;
    readonly targetBranchId?: string | null;
    readonly requireMfa?: boolean;
    readonly requireRecentAuth?: boolean;
    readonly requestId: string;
    readonly prisma?: PrismaClient;
    readonly transactionOptions?: TenantTransactionOptions;
  },
  callback: (
    tx: TenantTransactionClient,
    orgContext: VerifiedOrganizationContext,
  ) => Promise<T>,
): Promise<T> {
  const prisma = params.prisma ?? getPrismaClient();
  const orgContext = await requireOrganizationPermission(
    actor,
    permission,
    params,
  );

  return withTenantTransaction(
    prisma,
    {
      actorUserId: actor.userId,
      organizationId: orgContext.tenantId,
      actorScope: "ORGANIZATION_MEMBER",
      requestId: params.requestId,
    },
    async (tx) => {
      // Concurrency protection: re-verify live membership & org status inside the tenant transaction
      const liveMember = await tx.organizationMember.findUnique({
        where: { id: orgContext.memberId },
        include: { organization: { select: { status: true } } },
      });

      if (
        !liveMember ||
        liveMember.status !== "ACTIVE" ||
        liveMember.organization.status !== "ACTIVE" ||
        !hasOrganizationPermission(liveMember.role, permission)
      ) {
        throw new AuthorizationError(
          "Organization authorization changed concurrently and access was denied.",
        );
      }

      if (
        params.targetBranchId &&
        liveMember.assignedBranchId !== null &&
        liveMember.assignedBranchId !== params.targetBranchId
      ) {
        throw new AuthorizationError(
          "Branch scope authorization changed concurrently and access was denied.",
        );
      }

      return callback(tx, orgContext);
    },
    params.transactionOptions,
  );
}

/**
 * Deny-by-default future clinical privilege gate.
 * Proves that unverified doctor applications (`UNVERIFIED`, `PENDING_REVIEW`,
 * `REJECTED`, `SUSPENDED`, `REVOKED`), organization roles, platform admin roles,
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

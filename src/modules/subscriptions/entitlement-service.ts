import "server-only";
import {
  Prisma,
  type PrismaClient,
  type SubscriptionCategory,
  type SubscriptionStatus,
} from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import type {
  BranchLimitEvaluation,
  CommercialEntitlementEvaluator,
  OrganizationEntitlementLimits,
  SeatLimitEvaluation,
} from "@/platform/authz/entitlement-hooks";
import {
  requireActiveAccount,
  requirePlatformPermission,
  requireVerifiedEmail,
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withUserAccountTransaction,
  type TenantTransactionClient,
} from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
  isUniqueConstraintError,
} from "@/platform/errors";
import { formatBillingPeriodForDhaka } from "./domain/billing-math";
import { type CommercialEntitlementKey } from "./domain/catalog";
import {
  ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
  NON_PURCHASABLE_PRIVILEGES,
  type CapabilityQuery,
} from "./domain/entitlements";
import { lazilySyncInlineExpirationInTx } from "./lifecycle-service";

const SAFETY_SET: ReadonlySet<string> = new Set(
  ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
);
const NON_PURCHASABLE_SET: ReadonlySet<string> = new Set(
  NON_PURCHASABLE_PRIVILEGES,
);

export type EntitlementResolutionSource =
  | "SAFETY_FLOOR"
  | "DENIED_NON_PURCHASABLE"
  | "PLAN"
  | "FREE_FALLBACK"
  | "OVERRIDE"
  | "CONTRACT_CONFIG_REQUIRED"
  | "GRACE_RESTRICTED"
  | "WORKSPACE_RECOVERY_RESTRICTED"
  | "MISSING_DENIED";

export interface ResolvedFeatureEntitlement {
  readonly featureKey: string;
  readonly allowed: boolean;
  readonly valueType: "BOOLEAN" | "INTEGER" | "UNLIMITED";
  readonly boolValue: boolean | null;
  readonly intLimit: bigint | null;
  readonly isUnlimited: boolean;
  readonly requiresContractConfig: boolean;
  readonly configured: boolean;
  readonly source: EntitlementResolutionSource;
  readonly overrideExpiresAt: string | null;
}

export interface EffectiveEntitlementSnapshot {
  readonly subscriptionId: string | null;
  readonly category: SubscriptionCategory;
  readonly ownerType: "USER" | "ORGANIZATION";
  readonly ownerId: string;
  readonly planCode: string | null;
  readonly persistedStatus: SubscriptionStatus | null;
  readonly effectiveStatus: SubscriptionStatus | "NONE";
  readonly persistedTierCode: string | null;
  readonly effectiveTierCode: string | null;
  readonly freeFallbackActive: boolean;
  readonly inGracePeriod: boolean;
  readonly restrictedWorkspaceRecoveryMode: boolean;
  readonly canExpandWorkspaceResources: boolean;
  readonly currentPeriodStartIso: string | null;
  readonly currentPeriodEndIso: string | null;
  readonly gracePeriodEndsAtIso: string | null;
  readonly periodDisplayDhaka: {
    readonly startDhaka: string;
    readonly endDhaka: string;
  } | null;
  readonly features: Readonly<Record<string, ResolvedFeatureEntitlement>>;
  readonly alwaysAllowedSafetyCapabilities: readonly string[];
}

export interface OwnerScopeTarget {
  readonly ownerType: "USER" | "ORGANIZATION";
  readonly ownerUserId: string | null;
  readonly ownerOrganizationId: string | null;
  readonly tenantId: string | null;
  readonly category: SubscriptionCategory;
}

const grantOverrideSchema = z.object({
  ownerType: z.enum(["USER", "ORGANIZATION"]),
  ownerUserId: z.string().uuid().optional(),
  ownerOrganizationId: z.string().uuid().optional(),
  category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
  featureKey: z.string().trim().min(2).max(80),
  valueType: z.enum(["BOOLEAN", "INTEGER", "UNLIMITED"]),
  boolValue: z.boolean().nullable().optional(),
  intLimit: z
    .union([
      z.bigint(),
      z.number().int().nonnegative(),
      z.string().regex(/^\d+$/),
      z.null(),
    ])
    .optional(),
  reason: z.string().trim().min(3).max(500),
  startsAt: z.coerce.date().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
});

const revokeOverrideSchema = z.object({
  overrideId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500).optional(),
});

function assertNonClinicalCommercialFeatureKey(featureKey: string): void {
  const normalized = featureKey.trim();
  if (
    NON_PURCHASABLE_SET.has(normalized) ||
    normalized.toLowerCase().startsWith("clinical:")
  ) {
    throw new AuthorizationError(
      `Feature key "${normalized}" is a restricted clinical or trust privilege and cannot be granted via commercial entitlements.`,
    );
  }
}

function assertValidCategoryAndOwnerType(
  category: SubscriptionCategory,
  ownerType: "USER" | "ORGANIZATION",
): void {
  if (
    ((category === "PATIENT" || category === "DOCTOR") &&
      ownerType !== "USER") ||
    (category === "ENTERPRISE" && ownerType !== "ORGANIZATION")
  ) {
    throw new ValidationError(
      `Subscription category "${category}" requires ownerType "${
        category === "ENTERPRISE" ? "ORGANIZATION" : "USER"
      }".`,
    );
  }
}

/**
 * Grants an authorized customer-specific commercial entitlement override
 * (e.g. custom enterprise seats/branches/quotas or promotional adjustments).
 * Strictly requires MFA + recent-auth verified `FINANCE_ADMIN` or `SUPER_ADMIN`.
 */
export async function grantEntitlementOverride(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string | null;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = grantOverrideSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid entitlement override payload.",
    );
  }

  const data = parsed.data;
  assertNonClinicalCommercialFeatureKey(data.featureKey);
  assertValidCategoryAndOwnerType(data.category, data.ownerType);

  if (data.ownerType === "USER" && (!data.ownerUserId || data.ownerOrganizationId)) {
    throw new ValidationError(
      "USER overrides require ownerUserId and must not specify ownerOrganizationId.",
    );
  }
  if (
    data.ownerType === "ORGANIZATION" &&
    (!data.ownerOrganizationId || data.ownerUserId)
  ) {
    throw new ValidationError(
      "ORGANIZATION overrides require ownerOrganizationId and must not specify ownerUserId.",
    );
  }

  let boolValue: boolean | null = null;
  let intLimit: bigint | null = null;

  if (data.valueType === "BOOLEAN") {
    if (typeof data.boolValue !== "boolean") {
      throw new ValidationError("BOOLEAN override requires a boolean boolValue.");
    }
    boolValue = data.boolValue;
  } else if (data.valueType === "INTEGER") {
    if (data.intLimit === undefined || data.intLimit === null) {
      throw new ValidationError("INTEGER override requires a non-negative intLimit.");
    }
    intLimit = BigInt(data.intLimit);
    if (intLimit < 0n) {
      throw new ValidationError("INTEGER override intLimit must be >= 0.");
    }
  }

  const startsAt = data.startsAt ?? new Date();
  const expiresAt = data.expiresAt ?? null;
  if (expiresAt && expiresAt.getTime() <= startsAt.getTime()) {
    throw new ValidationError("Override expiresAt must be strictly after startsAt.");
  }

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
        let tenantId: string | null = null;
        if (data.ownerType === "USER") {
          const user = await tx.user.findUnique({
            where: { id: data.ownerUserId! },
            select: { id: true },
          });
          if (!user) {
            throw new NotFoundError("Target user for entitlement override not found.");
          }
        } else {
          const org = await tx.organization.findUnique({
            where: { id: data.ownerOrganizationId! },
            select: { id: true, tenantWorkspaceId: true },
          });
          if (!org) {
            throw new NotFoundError(
              "Target organization for entitlement override not found.",
            );
          }
          tenantId = org.tenantWorkspaceId;
        }

        const now = new Date();
        await tx.subscriptionEntitlementOverride.updateMany({
          where:
            data.ownerType === "USER"
              ? {
                  ownerType: "USER",
                  ownerUserId: data.ownerUserId!,
                  category: data.category,
                  featureKey: data.featureKey,
                  isActive: true,
                }
              : {
                  ownerType: "ORGANIZATION",
                  ownerOrganizationId: data.ownerOrganizationId!,
                  category: data.category,
                  featureKey: data.featureKey,
                  isActive: true,
                },
          data: {
            isActive: false,
            revokedByUserId: params.actor.userId,
            revokedAt: now,
          },
        });

        const created = await tx.subscriptionEntitlementOverride.create({
          data: {
            ownerType: data.ownerType,
            ownerUserId: data.ownerUserId ?? null,
            ownerOrganizationId: data.ownerOrganizationId ?? null,
            tenantId,
            category: data.category,
            featureKey: data.featureKey,
            valueType: data.valueType,
            boolValue,
            intLimit,
            reason: data.reason,
            startsAt,
            expiresAt,
            isActive: true,
            grantedByUserId: params.actor.userId,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "SUBSCRIPTION",
          severity: "WARNING",
          userId: params.actor.userId,
          tenantId,
          targetType: "subscription_entitlement_override",
          targetId: created.id,
          actorScope: "PLATFORM_ADMIN",
          requestId: params.requestId,
          ...(params.clientIp !== undefined ? { clientIp: params.clientIp } : {}),
          ...(params.userAgent !== undefined
            ? { userAgent: params.userAgent }
            : {}),
          metadata: {
            operation: "ENTITLEMENT_OVERRIDE_GRANTED",
            ownerType: data.ownerType,
            ownerId: data.ownerUserId ?? data.ownerOrganizationId,
            category: data.category,
            featureKey: data.featureKey,
            valueType: data.valueType,
            intLimit: intLimit !== null ? intLimit.toString() : null,
            boolValue,
            expiresAt: expiresAt?.toISOString() ?? null,
          },
        });

        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isUniqueConstraintError(error) || isSerializationConflictError(error)) {
      throw new ConflictError(
        "Concurrent entitlement override modification; please retry.",
      );
    }
    throw error;
  }
}

export async function revokeEntitlementOverride(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  const parsed = revokeOverrideSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid revoke override payload.",
    );
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.subscriptionEntitlementOverride.findUnique({
        where: { id: parsed.data.overrideId },
      });
      if (!existing) {
        throw new NotFoundError("Entitlement override was not found.");
      }
      if (!existing.isActive) {
        return existing;
      }

      const revoked = await tx.subscriptionEntitlementOverride.update({
        where: { id: existing.id },
        data: {
          isActive: false,
          revokedByUserId: params.actor.userId,
          revokedAt: new Date(),
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "SUBSCRIPTION",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: existing.tenantId,
        targetType: "subscription_entitlement_override",
        targetId: existing.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: "ENTITLEMENT_OVERRIDE_REVOKED",
          featureKey: existing.featureKey,
          reason: parsed.data.reason ?? "Admin revocation",
        },
      });

      return revoked;
    },
  );
}

function buildResolvedFeatureFromDbRow(
  row: {
    featureKey: string;
    valueType: "BOOLEAN" | "INTEGER" | "UNLIMITED";
    boolValue: boolean | null;
    intLimit: bigint | null;
    requiresContractConfig: boolean;
  },
  source: EntitlementResolutionSource,
): ResolvedFeatureEntitlement {
  if (NON_PURCHASABLE_SET.has(row.featureKey)) {
    return Object.freeze({
      featureKey: row.featureKey,
      allowed: false,
      valueType: "BOOLEAN",
      boolValue: false,
      intLimit: null,
      isUnlimited: false,
      requiresContractConfig: false,
      configured: false,
      source: "DENIED_NON_PURCHASABLE",
      overrideExpiresAt: null,
    });
  }

  if (row.requiresContractConfig) {
    return Object.freeze({
      featureKey: row.featureKey,
      allowed: false,
      valueType: "INTEGER",
      boolValue: null,
      intLimit: 0n,
      isUnlimited: false,
      requiresContractConfig: true,
      configured: false,
      source: "CONTRACT_CONFIG_REQUIRED",
      overrideExpiresAt: null,
    });
  }

  if (row.valueType === "BOOLEAN") {
    return Object.freeze({
      featureKey: row.featureKey,
      allowed: row.boolValue === true,
      valueType: "BOOLEAN",
      boolValue: row.boolValue === true,
      intLimit: null,
      isUnlimited: false,
      requiresContractConfig: false,
      configured: true,
      source,
      overrideExpiresAt: null,
    });
  }

  if (row.valueType === "UNLIMITED") {
    return Object.freeze({
      featureKey: row.featureKey,
      allowed: true,
      valueType: "UNLIMITED",
      boolValue: null,
      intLimit: null,
      isUnlimited: true,
      requiresContractConfig: false,
      configured: true,
      source,
      overrideExpiresAt: null,
    });
  }

  const limit = row.intLimit ?? 0n;
  return Object.freeze({
    featureKey: row.featureKey,
    allowed: limit > 0n,
    valueType: "INTEGER",
    boolValue: null,
    intLimit: limit,
    isUnlimited: false,
    requiresContractConfig: false,
    configured: true,
    source,
    overrideExpiresAt: null,
  });
}

function buildMissingDeniedFeature(featureKey: string): ResolvedFeatureEntitlement {
  if (SAFETY_SET.has(featureKey)) {
    return Object.freeze({
      featureKey,
      allowed: true,
      valueType: "BOOLEAN",
      boolValue: true,
      intLimit: null,
      isUnlimited: false,
      requiresContractConfig: false,
      configured: true,
      source: "SAFETY_FLOOR",
      overrideExpiresAt: null,
    });
  }
  if (NON_PURCHASABLE_SET.has(featureKey)) {
    return Object.freeze({
      featureKey,
      allowed: false,
      valueType: "BOOLEAN",
      boolValue: false,
      intLimit: null,
      isUnlimited: false,
      requiresContractConfig: false,
      configured: false,
      source: "DENIED_NON_PURCHASABLE",
      overrideExpiresAt: null,
    });
  }
  return Object.freeze({
    featureKey,
    allowed: false,
    valueType: "INTEGER",
    boolValue: null,
    intLimit: 0n,
    isUnlimited: false,
    requiresContractConfig: false,
    configured: false,
    source: "MISSING_DENIED",
    overrideExpiresAt: null,
  });
}

/**
 * Resolves database-driven effective commercial entitlements directly from live
 * PostgreSQL `subscriptions`, `plan_entitlements`, and active non-expired
 * `subscription_entitlement_overrides` inside an active transaction.
 *
 * Security Invariants:
 * - Performs inline lazy expiration if period/trial/grace ended (never relies on stale cache).
 * - Missing or unconfigured contract limits NEVER grant unlimited access (`limit = 0n`, denied).
 * - Expired/canceled/incomplete ENTERPRISE workspaces enter recovery-safe restricted mode
 *   (`canExpandWorkspaceResources = false`) without deleting customer records.
 * - Expired/canceled/incomplete PATIENT/DOCTOR accounts fall back to `FREE` plan limits.
 * - `PAST_DUE` within grace pauses new expansion and commercial consumption while keeping
 *   subscription continuity intact until grace expiry.
 */
export async function resolveEffectiveEntitlementsInTx(
  tx: TenantTransactionClient,
  params: {
    readonly owner: OwnerScopeTarget;
    readonly actorUserId: string;
    readonly requestId: string;
    readonly now?: Date;
  },
): Promise<EffectiveEntitlementSnapshot> {
  const now = params.now ?? new Date();
  const { owner } = params;
  const ownerId =
    owner.ownerType === "USER" ? owner.ownerUserId! : owner.ownerOrganizationId!;

  const latest = await tx.subscription.findFirst({
    where:
      owner.ownerType === "USER"
        ? {
            ownerType: "USER",
            ownerUserId: owner.ownerUserId,
            category: owner.category,
          }
        : {
            ownerType: "ORGANIZATION",
            ownerOrganizationId: owner.ownerOrganizationId,
            category: owner.category,
          },
    include: {
      plan: true,
      planPrice: true,
      pendingUpgradePlanPrice: { include: { plan: true } },
      pendingDowngradePlanPrice: { include: { plan: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const isIndividual =
    owner.category === "PATIENT" || owner.category === "DOCTOR";

  if (!latest) {
    const fallbackPlan = isIndividual
      ? await tx.subscriptionPlan.findUnique({
          where: {
            code: owner.category === "PATIENT" ? "PATIENT_FREE" : "DOCTOR_FREE",
          },
          include: { entitlements: true },
        })
      : null;

    const features: Record<string, ResolvedFeatureEntitlement> = {};
    for (const row of fallbackPlan?.entitlements ?? []) {
      features[row.featureKey] = buildResolvedFeatureFromDbRow(
        row,
        "FREE_FALLBACK",
      );
    }

    return Object.freeze({
      subscriptionId: null,
      category: owner.category,
      ownerType: owner.ownerType,
      ownerId,
      planCode: fallbackPlan?.code ?? null,
      persistedStatus: null,
      effectiveStatus: "NONE" as const,
      persistedTierCode: null,
      effectiveTierCode: isIndividual ? "FREE" : null,
      freeFallbackActive: isIndividual,
      inGracePeriod: false,
      restrictedWorkspaceRecoveryMode: !isIndividual,
      canExpandWorkspaceResources: false,
      currentPeriodStartIso: null,
      currentPeriodEndIso: null,
      gracePeriodEndsAtIso: null,
      periodDisplayDhaka: null,
      features: Object.freeze(features),
      alwaysAllowedSafetyCapabilities: ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
    });
  }

  const { sub, evaluation } = await lazilySyncInlineExpirationInTx(
    tx,
    latest,
    params.actorUserId,
    params.requestId,
    now,
  );

  const inGracePeriod =
    evaluation.effectiveStatus === "PAST_DUE" &&
    sub.gracePeriodEndsAt !== null &&
    sub.gracePeriodEndsAt.getTime() > now.getTime();

  const isActiveOrTrialing =
    evaluation.effectiveStatus === "TRIALING" ||
    evaluation.effectiveStatus === "ACTIVE";

  const features: Record<string, ResolvedFeatureEntitlement> = {};

  if (isActiveOrTrialing) {
    const planEnts = await tx.planEntitlement.findMany({
      where: { planId: sub.planId },
    });
    for (const row of planEnts) {
      features[row.featureKey] = buildResolvedFeatureFromDbRow(row, "PLAN");
    }

    // Apply authorized active non-expired customer-specific overrides
    const activeOverrides = await tx.subscriptionEntitlementOverride.findMany({
      where:
        owner.ownerType === "USER"
          ? {
              ownerType: "USER",
              ownerUserId: owner.ownerUserId,
              category: owner.category,
              isActive: true,
              startsAt: { lte: now },
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            }
          : {
              ownerType: "ORGANIZATION",
              ownerOrganizationId: owner.ownerOrganizationId,
              category: owner.category,
              isActive: true,
              startsAt: { lte: now },
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
    });

    for (const ov of activeOverrides) {
      if (NON_PURCHASABLE_SET.has(ov.featureKey)) continue;
      features[ov.featureKey] = Object.freeze({
        featureKey: ov.featureKey,
        allowed:
          ov.valueType === "BOOLEAN"
            ? ov.boolValue === true
            : ov.valueType === "UNLIMITED"
              ? true
              : (ov.intLimit ?? 0n) > 0n,
        valueType: ov.valueType,
        boolValue: ov.boolValue,
        intLimit: ov.intLimit,
        isUnlimited: ov.valueType === "UNLIMITED",
        requiresContractConfig: false,
        configured: true,
        source: "OVERRIDE",
        overrideExpiresAt: ov.expiresAt?.toISOString() ?? null,
      });
    }
  } else if (isIndividual) {
    // Individual EXPIRED / CANCELED / INCOMPLETE / PAST_DUE -> FREE tier fallback
    const freePlan = await tx.subscriptionPlan.findUnique({
      where: {
        code: owner.category === "PATIENT" ? "PATIENT_FREE" : "DOCTOR_FREE",
      },
      include: { entitlements: true },
    });
    for (const row of freePlan?.entitlements ?? []) {
      features[row.featureKey] = buildResolvedFeatureFromDbRow(
        row,
        inGracePeriod ? "GRACE_RESTRICTED" : "FREE_FALLBACK",
      );
    }
  } else {
    // ENTERPRISE PAST_DUE (grace) or EXPIRED/CANCELED/INCOMPLETE ->
    // Restrict new resource expansion cleanly while preserving existing workspace records
    const planEnts = await tx.planEntitlement.findMany({
      where: { planId: sub.planId },
    });
    const restrictionSource: EntitlementResolutionSource = inGracePeriod
      ? "GRACE_RESTRICTED"
      : "WORKSPACE_RECOVERY_RESTRICTED";
    for (const row of planEnts) {
      features[row.featureKey] = Object.freeze({
        featureKey: row.featureKey,
        allowed: false,
        valueType: row.valueType,
        boolValue: row.valueType === "BOOLEAN" ? false : null,
        intLimit: row.valueType === "BOOLEAN" ? null : 0n,
        isUnlimited: false,
        requiresContractConfig: row.requiresContractConfig,
        configured: !row.requiresContractConfig,
        source: restrictionSource,
        overrideExpiresAt: null,
      });
    }
  }

  return Object.freeze({
    subscriptionId: sub.id,
    category: sub.category,
    ownerType: sub.ownerType,
    ownerId,
    planCode: isActiveOrTrialing
      ? sub.plan.code
      : isIndividual
        ? owner.category === "PATIENT"
          ? "PATIENT_FREE"
          : "DOCTOR_FREE"
        : sub.plan.code,
    persistedStatus: sub.status,
    effectiveStatus: evaluation.effectiveStatus,
    persistedTierCode: sub.plan.tierCode,
    effectiveTierCode: evaluation.effectiveTierCode,
    freeFallbackActive: evaluation.freeFallbackActive,
    inGracePeriod,
    restrictedWorkspaceRecoveryMode: evaluation.restrictedWorkspaceRecoveryMode,
    canExpandWorkspaceResources: isActiveOrTrialing && !inGracePeriod,
    currentPeriodStartIso: sub.currentPeriodStart.toISOString(),
    currentPeriodEndIso: sub.currentPeriodEnd.toISOString(),
    gracePeriodEndsAtIso: sub.gracePeriodEndsAt?.toISOString() ?? null,
    periodDisplayDhaka: formatBillingPeriodForDhaka(
      sub.currentPeriodStart,
      sub.currentPeriodEnd,
    ),
    features: Object.freeze(features),
    alwaysAllowedSafetyCapabilities: ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
  });
}

export async function resolveEffectiveEntitlements(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<EffectiveEntitlementSnapshot> {
  const prisma = params.prisma ?? getPrismaClient();
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  if (params.category === "PATIENT" || params.category === "DOCTOR") {
    return withUserAccountTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: params.category === "DOCTOR" ? "DOCTOR" : "PATIENT",
        requestId: params.requestId,
      },
      async (tx) =>
        resolveEffectiveEntitlementsInTx(tx, {
          owner: {
            ownerType: "USER",
            ownerUserId: params.actor.userId,
            ownerOrganizationId: null,
            tenantId: null,
            category: params.category,
          },
          actorUserId: params.actor.userId,
          requestId: params.requestId,
          ...(params.now ? { now: params.now } : {}),
        }),
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    "org:billing:read",
    {
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      requestId: params.requestId,
      prisma,
    },
    async (tx, orgCtx) =>
      resolveEffectiveEntitlementsInTx(tx, {
        owner: {
          ownerType: "ORGANIZATION",
          ownerUserId: null,
          ownerOrganizationId: orgCtx.organizationId,
          tenantId: orgCtx.tenantId,
          category: "ENTERPRISE",
        },
        actorUserId: params.actor.userId,
        requestId: params.requestId,
        ...(params.now ? { now: params.now } : {}),
      }),
  );
}

/**
 * Evaluates a single capability query against a live `EffectiveEntitlementSnapshot`,
 * enforcing the non-negotiable safety floor and non-purchasable clinical separation.
 */
export function evaluateFeatureFromSnapshot(
  capability: CapabilityQuery | CommercialEntitlementKey | string,
  snapshot: EffectiveEntitlementSnapshot,
): ResolvedFeatureEntitlement {
  if (SAFETY_SET.has(capability)) {
    return Object.freeze({
      featureKey: capability,
      allowed: true,
      valueType: "BOOLEAN",
      boolValue: true,
      intLimit: null,
      isUnlimited: false,
      requiresContractConfig: false,
      configured: true,
      source: "SAFETY_FLOOR",
      overrideExpiresAt: null,
    });
  }

  if (NON_PURCHASABLE_SET.has(capability) || capability.startsWith("clinical:")) {
    return Object.freeze({
      featureKey: capability,
      allowed: false,
      valueType: "BOOLEAN",
      boolValue: false,
      intLimit: null,
      isUnlimited: false,
      requiresContractConfig: false,
      configured: false,
      source: "DENIED_NON_PURCHASABLE",
      overrideExpiresAt: null,
    });
  }

  return snapshot.features[capability] ?? buildMissingDeniedFeature(capability);
}

export async function evaluateStaffSeatCapacityInTx(
  tx: TenantTransactionClient,
  params: {
    readonly organizationId: string;
    readonly tenantId: string;
    readonly currentOccupiedSeats: number;
    readonly actorUserId: string;
    readonly requestId: string;
    readonly now?: Date;
  },
): Promise<SeatLimitEvaluation> {
  const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
    owner: {
      ownerType: "ORGANIZATION",
      ownerUserId: null,
      ownerOrganizationId: params.organizationId,
      tenantId: params.tenantId,
      category: "ENTERPRISE",
    },
    actorUserId: params.actorUserId,
    requestId: params.requestId,
    ...(params.now ? { now: params.now } : {}),
  });

  const seatFeature = evaluateFeatureFromSnapshot("ORG_STAFF_SEAT_LIMIT", snapshot);
  if (!snapshot.canExpandWorkspaceResources || !seatFeature.allowed) {
    const reason =
      seatFeature.source === "CONTRACT_CONFIG_REQUIRED"
        ? "Enterprise contract staff seat limit must be explicitly configured before adding seats."
        : snapshot.inGracePeriod
          ? "Workspace subscription is in past-due grace period; new staff seat expansion is paused until payment is resolved."
          : "An active or trialing Enterprise subscription with available staff seat capacity is required before inviting or activating new staff.";
    return Object.freeze({
      allowed: false,
      currentOccupiedSeats: params.currentOccupiedSeats,
      maxStaffSeats: 0,
      remainingSeats: 0,
      reason,
    });
  }

  if (seatFeature.isUnlimited) {
    return Object.freeze({
      allowed: true,
      currentOccupiedSeats: params.currentOccupiedSeats,
      maxStaffSeats: Number.MAX_SAFE_INTEGER,
      remainingSeats: Number.MAX_SAFE_INTEGER,
      reason: "Unlimited enterprise staff seats configured by authorized contract.",
    });
  }

  const maxSeats = Number(seatFeature.intLimit ?? 0n);
  const allowed = params.currentOccupiedSeats < maxSeats;
  return Object.freeze({
    allowed,
    currentOccupiedSeats: params.currentOccupiedSeats,
    maxStaffSeats: maxSeats,
    remainingSeats: Math.max(0, maxSeats - params.currentOccupiedSeats),
    reason: allowed
      ? "Within active organization staff seat allowance."
      : `Organization staff seat limit (${maxSeats}) reached (occupied: ${params.currentOccupiedSeats}). Existing staff records remain preserved; upgrade or free capacity before adding new staff.`,
  });
}

export async function evaluateBranchCapacityInTx(
  tx: TenantTransactionClient,
  params: {
    readonly organizationId: string;
    readonly tenantId: string;
    readonly currentActiveBranches: number;
    readonly actorUserId: string;
    readonly requestId: string;
    readonly now?: Date;
  },
): Promise<BranchLimitEvaluation> {
  const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
    owner: {
      ownerType: "ORGANIZATION",
      ownerUserId: null,
      ownerOrganizationId: params.organizationId,
      tenantId: params.tenantId,
      category: "ENTERPRISE",
    },
    actorUserId: params.actorUserId,
    requestId: params.requestId,
    ...(params.now ? { now: params.now } : {}),
  });

  const branchFeature = evaluateFeatureFromSnapshot("ORG_BRANCH_LIMIT", snapshot);
  if (!snapshot.canExpandWorkspaceResources || !branchFeature.allowed) {
    const reason =
      branchFeature.source === "CONTRACT_CONFIG_REQUIRED"
        ? "Enterprise contract branch limit must be explicitly configured before creating branches."
        : snapshot.inGracePeriod
          ? "Workspace subscription is in past-due grace period; new branch creation is paused until payment is resolved."
          : "An active or trialing Enterprise subscription with available branch capacity is required before creating new branches.";
    return Object.freeze({
      allowed: false,
      currentActiveBranches: params.currentActiveBranches,
      maxBranches: 0,
      remainingBranches: 0,
      reason,
    });
  }

  if (branchFeature.isUnlimited) {
    return Object.freeze({
      allowed: true,
      currentActiveBranches: params.currentActiveBranches,
      maxBranches: Number.MAX_SAFE_INTEGER,
      remainingBranches: Number.MAX_SAFE_INTEGER,
      reason: "Unlimited enterprise branches configured by authorized contract.",
    });
  }

  const maxBranches = Number(branchFeature.intLimit ?? 0n);
  const allowed = params.currentActiveBranches < maxBranches;
  return Object.freeze({
    allowed,
    currentActiveBranches: params.currentActiveBranches,
    maxBranches,
    remainingBranches: Math.max(0, maxBranches - params.currentActiveBranches),
    reason: allowed
      ? "Within active organization branch allowance."
      : `Organization branch limit (${maxBranches}) reached (active: ${params.currentActiveBranches}). Existing branches remain preserved; upgrade or deactivate a branch before adding another.`,
  });
}

export async function listEntitlementOverridesForOwner(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  if (params.category === "PATIENT" || params.category === "DOCTOR") {
    return withUserAccountTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: params.category === "DOCTOR" ? "DOCTOR" : "PATIENT",
        requestId: params.requestId,
      },
      async (tx) =>
        tx.subscriptionEntitlementOverride.findMany({
          where: {
            ownerType: "USER",
            ownerUserId: params.actor.userId,
            category: params.category,
          },
          orderBy: { createdAt: "desc" },
        }),
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    "org:billing:read",
    {
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      requestId: params.requestId,
      prisma,
    },
    async (tx, orgCtx) =>
      tx.subscriptionEntitlementOverride.findMany({
        where: {
          ownerType: "ORGANIZATION",
          ownerOrganizationId: orgCtx.organizationId,
          category: "ENTERPRISE",
        },
        orderBy: { createdAt: "desc" },
      }),
  );
}

/**
 * Persistent STEP 06C implementation of `CommercialEntitlementEvaluator` backed by
 * PostgreSQL `subscriptions`, `plan_entitlements`, and `subscription_entitlement_overrides`.
 */
export function createPersistentEntitlementEvaluator(params: {
  readonly prisma?: PrismaClient;
  readonly actorUserId: string;
  readonly requestId: string;
}): CommercialEntitlementEvaluator {
  const prisma = params.prisma ?? getPrismaClient();

  async function resolveForOrg(
    organizationId: string,
  ): Promise<{ snapshot: EffectiveEntitlementSnapshot; tenantId: string }> {
    return withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actorUserId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const org = await tx.organization.findUnique({
          where: { id: organizationId },
          select: { id: true, tenantWorkspaceId: true },
        });
        if (!org) {
          throw new NotFoundError("Organization was not found.");
        }
        const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
          owner: {
            ownerType: "ORGANIZATION",
            ownerUserId: null,
            ownerOrganizationId: org.id,
            tenantId: org.tenantWorkspaceId,
            category: "ENTERPRISE",
          },
          actorUserId: params.actorUserId,
          requestId: params.requestId,
        });
        return { snapshot, tenantId: org.tenantWorkspaceId };
      },
    );
  }

  function toOrganizationLimits(
    snapshot: EffectiveEntitlementSnapshot,
  ): OrganizationEntitlementLimits {
    const seats = evaluateFeatureFromSnapshot("ORG_STAFF_SEAT_LIMIT", snapshot);
    const branches = evaluateFeatureFromSnapshot("ORG_BRANCH_LIMIT", snapshot);
    const ai = evaluateFeatureFromSnapshot("AI_USAGE_QUOTA", snapshot);
    const tier = snapshot.effectiveTierCode;
    const enterprisePlanId: OrganizationEntitlementLimits["enterprisePlanId"] =
      tier === "BUSINESS" || tier === "ENTERPRISE" ? tier : "STARTER";

    return Object.freeze({
      enterprisePlanId,
      enforcementMode: "STEP_06_ENFORCED" as const,
      maxStaffSeats: !snapshot.canExpandWorkspaceResources || !seats.allowed
        ? 0
        : seats.isUnlimited
          ? Number.MAX_SAFE_INTEGER
          : Number(seats.intLimit ?? 0n),
      maxBranches: !snapshot.canExpandWorkspaceResources || !branches.allowed
        ? 0
        : branches.isUnlimited
          ? Number.MAX_SAFE_INTEGER
          : Number(branches.intLimit ?? 0n),
      monthlyAiUsageQuota: !ai.allowed
        ? 0
        : ai.isUnlimited
          ? Number.MAX_SAFE_INTEGER
          : Number(ai.intLimit ?? 0n),
      premiumAnalyticsEnabled: evaluateFeatureFromSnapshot(
        "ORG_ADVANCED_ANALYTICS",
        snapshot,
      ).allowed,
      organizationBrandingEnabled: evaluateFeatureFromSnapshot(
        "ORG_CUSTOM_BRANDING",
        snapshot,
      ).allowed,
      integrationAccessEnabled: evaluateFeatureFromSnapshot(
        "ORG_INTEGRATION_QUOTA",
        snapshot,
      ).allowed,
      prioritySupportEnabled: evaluateFeatureFromSnapshot(
        "PRIORITY_SUPPORT",
        snapshot,
      ).allowed,
    });
  }

  return {
    async getOrganizationEntitlements(
      organizationId: string,
    ): Promise<OrganizationEntitlementLimits> {
      const { snapshot } = await resolveForOrg(organizationId);
      return toOrganizationLimits(snapshot);
    },

    async evaluateStaffSeatCapacity(
      organizationId: string,
      currentOccupiedSeats: number,
    ): Promise<SeatLimitEvaluation> {
      return withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: params.actorUserId,
          actorScope: "SYSTEM",
          requestId: params.requestId,
        },
        async (tx) => {
          const org = await tx.organization.findUnique({
            where: { id: organizationId },
            select: { id: true, tenantWorkspaceId: true },
          });
          if (!org) throw new NotFoundError("Organization was not found.");
          return evaluateStaffSeatCapacityInTx(tx, {
            organizationId: org.id,
            tenantId: org.tenantWorkspaceId,
            currentOccupiedSeats,
            actorUserId: params.actorUserId,
            requestId: params.requestId,
          });
        },
      );
    },

    async evaluateBranchCapacity(
      organizationId: string,
      currentActiveBranches: number,
    ): Promise<BranchLimitEvaluation> {
      return withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: params.actorUserId,
          actorScope: "SYSTEM",
          requestId: params.requestId,
        },
        async (tx) => {
          const org = await tx.organization.findUnique({
            where: { id: organizationId },
            select: { id: true, tenantWorkspaceId: true },
          });
          if (!org) throw new NotFoundError("Organization was not found.");
          return evaluateBranchCapacityInTx(tx, {
            organizationId: org.id,
            tenantId: org.tenantWorkspaceId,
            currentActiveBranches,
            actorUserId: params.actorUserId,
            requestId: params.requestId,
          });
        },
      );
    },

    resolveSubscriptionOwnerType(
      category: SubscriptionCategory,
    ): "INDIVIDUAL_USER" | "ORGANIZATION_WORKSPACE" {
      return category === "ENTERPRISE"
        ? "ORGANIZATION_WORKSPACE"
        : "INDIVIDUAL_USER";
    },
  };
}

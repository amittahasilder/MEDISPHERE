import "server-only";
import {
  Prisma,
  type BillingInterval,
  type PlanPrice,
  type PrismaClient,
  type Subscription,
  type SubscriptionCategory,
  type SubscriptionPlan,
  type SubscriptionStatus,
} from "@/generated/prisma/client";
import { z } from "zod";
import {
  recordAuthSecurityEvent,
  writeSecurityAuditInTransaction,
} from "@/modules/auth";
import { finalizeReservedCouponsForSubscriptionInTx } from "./coupon-service";
import { ORGANIZATION_PERMISSIONS, PLATFORM_PERMISSIONS } from "@/platform/authz";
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
import {
  addCalendarYearsUtc,
  addDaysUtc,
  assertValidSubscriptionTransition,
  calculateUpgradeProrationPreview,
  computeBillingPeriodEndUtc,
  evaluateInlineSubscriptionStatus,
  formatBillingPeriodForDhaka,
  getPlanTierRank,
  type UpgradeProrationPreview,
} from "./domain/billing-math";
import { ALWAYS_ALLOWED_SAFETY_CAPABILITIES } from "./domain/entitlements";

const DEFAULT_GRACE_PERIOD_DAYS = 7;

const ownerTargetSchema = z.object({
  category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
  organizationId: z.string().uuid().optional(),
});

const activateFreeSchema = ownerTargetSchema.extend({
  planCode: z.enum(["PATIENT_FREE", "DOCTOR_FREE"]),
  billingInterval: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

const startTrialSchema = ownerTargetSchema.extend({
  planCode: z.string().trim().min(3).max(60),
  billingInterval: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

const customAgreementSchema = z.object({
  agreementRef: z.string().trim().min(4).max(120),
  agreedAmountMinor: z.union([
    z.bigint(),
    z.number().int().positive(),
    z.string().regex(/^[1-9]\d*$/),
  ]),
});

const requestPaidCheckoutSchema = ownerTargetSchema.extend({
  planCode: z.string().trim().min(3).max(60),
  billingInterval: z.enum(["MONTHLY", "ANNUAL"]),
  customAgreement: customAgreementSchema.optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

const scheduleDowngradeSchema = ownerTargetSchema.extend({
  subscriptionId: z.string().uuid(),
  targetPlanCode: z.string().trim().min(3).max(60),
  targetBillingInterval: z.enum(["MONTHLY", "ANNUAL"]).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

const cancelSubscriptionSchema = ownerTargetSchema.extend({
  subscriptionId: z.string().uuid(),
  immediate: z.boolean().default(false),
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

interface ResolvedOwnerScope {
  readonly ownerType: "USER" | "ORGANIZATION";
  readonly ownerUserId: string | null;
  readonly ownerOrganizationId: string | null;
  readonly tenantId: string | null;
  readonly category: SubscriptionCategory;
}

type SubscriptionWithPlanAndPrices = Subscription & {
  plan: SubscriptionPlan;
  planPrice: PlanPrice;
  pendingUpgradePlanPrice: (PlanPrice & { plan: SubscriptionPlan }) | null;
  pendingDowngradePlanPrice: (PlanPrice & { plan: SubscriptionPlan }) | null;
};

async function runOwnedSubscriptionTx<T>(
  params: {
    readonly actor: VerifiedAuthActor;
    readonly category: SubscriptionCategory;
    readonly organizationId?: string | undefined;
    readonly accessMode: "READ" | "MANAGE";
    readonly requestId: string;
    readonly prisma: PrismaClient;
    readonly isolationLevel?: Prisma.TransactionIsolationLevel;
  },
  fn: (
    tx: TenantTransactionClient,
    owner: ResolvedOwnerScope,
  ) => Promise<T>,
): Promise<T> {
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  if (params.category === "PATIENT" || params.category === "DOCTOR") {
    return withUserAccountTransaction(
      params.prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: params.category === "DOCTOR" ? "DOCTOR" : "PATIENT",
        requestId: params.requestId,
      },
      async (tx) =>
        fn(tx, {
          ownerType: "USER",
          ownerUserId: params.actor.userId,
          ownerOrganizationId: null,
          tenantId: null,
          category: params.category,
        }),
      params.isolationLevel ? { isolationLevel: params.isolationLevel } : {},
    );
  }

  // ENTERPRISE strictly requires active organization workspace & billing permission
  const permission =
    params.accessMode === "READ"
      ? ORGANIZATION_PERMISSIONS.ORG_BILLING_READ
      : ORGANIZATION_PERMISSIONS.ORG_BILLING_MANAGE;

  return withVerifiedOrganizationTransaction(
    params.actor,
    permission,
    {
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      requestId: params.requestId,
      prisma: params.prisma,
      ...(params.isolationLevel
        ? { transactionOptions: { isolationLevel: params.isolationLevel } }
        : {}),
    },
    async (tx, orgCtx) =>
      fn(tx, {
        ownerType: "ORGANIZATION",
        ownerUserId: null,
        ownerOrganizationId: orgCtx.organizationId,
        tenantId: orgCtx.tenantId,
        category: "ENTERPRISE",
      }),
  );
}

function assertPlanMatchesCategoryAndOwner(
  plan: SubscriptionPlan,
  owner: ResolvedOwnerScope,
): void {
  if (
    plan.category !== owner.category ||
    plan.allowedOwnerType !== owner.ownerType
  ) {
    throw new AuthorizationError(
      `Plan "${plan.code}" (${plan.category}/${plan.allowedOwnerType}) is incompatible with ${owner.category}/${owner.ownerType} ownership.`,
    );
  }
}

async function loadLatestOwnerSubscription(
  tx: TenantTransactionClient,
  owner: ResolvedOwnerScope,
): Promise<SubscriptionWithPlanAndPrices | null> {
  return tx.subscription.findFirst({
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
}

export async function lazilySyncInlineExpirationInTx(
  tx: TenantTransactionClient,
  sub: SubscriptionWithPlanAndPrices,
  actorUserId: string,
  requestId: string,
  now: Date,
): Promise<{
  readonly sub: SubscriptionWithPlanAndPrices;
  readonly evaluation: ReturnType<typeof evaluateInlineSubscriptionStatus>;
}> {
  const evaluation = evaluateInlineSubscriptionStatus({
    category: sub.category,
    tierCode: sub.plan.tierCode,
    status: sub.status,
    currentPeriodEnd: sub.currentPeriodEnd,
    trialEndsAt: sub.trialEndsAt,
    gracePeriodEndsAt: sub.gracePeriodEndsAt,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    now,
  });

  if (!evaluation.statusChanged) {
    return { sub, evaluation };
  }

  const nextStatus = evaluation.effectiveStatus;
  const eventType =
    sub.status === "TRIALING"
      ? "TRIAL_EXPIRED"
      : nextStatus === "CANCELED"
        ? "CANCELED"
        : "EXPIRED";

  const updated = await tx.subscription.update({
    where: { id: sub.id },
    data: {
      status: nextStatus,
      ...(nextStatus === "EXPIRED" ? { expiresAt: now } : {}),
      ...(nextStatus === "CANCELED" ? { canceledAt: now } : {}),
      pendingUpgradePlanPriceId: null,
    },
    include: {
      plan: true,
      planPrice: true,
      pendingUpgradePlanPrice: { include: { plan: true } },
      pendingDowngradePlanPrice: { include: { plan: true } },
    },
  });

  await tx.subscriptionLifecycleEvent.create({
    data: {
      subscriptionId: sub.id,
      tenantId: sub.tenantId,
      eventType,
      previousStatus: sub.status,
      newStatus: nextStatus,
      fromPlanPriceId: sub.planPriceId,
      toPlanPriceId: sub.planPriceId,
      actorUserId,
      requestId,
      metadata: {
        inlineLazyEvaluation: true,
        freeFallbackActive: evaluation.freeFallbackActive,
        restrictedWorkspaceRecoveryMode:
          evaluation.restrictedWorkspaceRecoveryMode,
      },
    },
  });

  return { sub: updated, evaluation };
}

export interface EffectiveSubscriptionSnapshot {
  readonly subscriptionId: string | null;
  readonly category: SubscriptionCategory;
  readonly ownerType: "USER" | "ORGANIZATION";
  readonly persistedStatus: SubscriptionStatus | null;
  readonly effectiveStatus: SubscriptionStatus | "NONE";
  readonly persistedTierCode: string | null;
  readonly effectiveTierCode: string | null;
  readonly freeFallbackActive: boolean;
  readonly restrictedWorkspaceRecoveryMode: boolean;
  readonly alwaysAllowedSafetyCapabilities: readonly string[];
  readonly pendingUpgradePlanCode: string | null;
  readonly pendingDowngradePlanCode: string | null;
  readonly periodDisplayDhaka: {
    readonly startDhaka: string;
    readonly endDhaka: string;
  } | null;
  readonly currentPeriodStartIso: string | null;
  readonly currentPeriodEndIso: string | null;
  readonly customAgreementRef: string | null;
  readonly customAgreedAmountMinor: string | null;
}

/**
 * Evaluates an owner's effective subscription inline (catching expired trials,
 * ended billing periods, scheduled cancellations, and expired grace windows even
 * when no background scheduler ran), applying free fallback (`PATIENT`/`DOCTOR`)
 * or restricted workspace recovery (`ENTERPRISE`) without ever deleting customer data.
 */
export async function getEffectiveSubscriptionForOwner(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<EffectiveSubscriptionSnapshot> {
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  return runOwnedSubscriptionTx(
    {
      actor: params.actor,
      category: params.category,
      organizationId: params.organizationId,
      accessMode: "READ",
      requestId: params.requestId,
      prisma,
    },
    async (tx, owner) => {
      const latest = await loadLatestOwnerSubscription(tx, owner);
      if (!latest) {
        const isIndividual =
          owner.category === "PATIENT" || owner.category === "DOCTOR";
        return Object.freeze({
          subscriptionId: null,
          category: owner.category,
          ownerType: owner.ownerType,
          persistedStatus: null,
          effectiveStatus: "NONE" as const,
          persistedTierCode: null,
          effectiveTierCode: isIndividual ? "FREE" : null,
          freeFallbackActive: isIndividual,
          restrictedWorkspaceRecoveryMode: !isIndividual,
          alwaysAllowedSafetyCapabilities: ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
          pendingUpgradePlanCode: null,
          pendingDowngradePlanCode: null,
          periodDisplayDhaka: null,
          currentPeriodStartIso: null,
          currentPeriodEndIso: null,
          customAgreementRef: null,
          customAgreedAmountMinor: null,
        });
      }

      const { sub, evaluation } = await lazilySyncInlineExpirationInTx(
        tx,
        latest,
        params.actor.userId,
        params.requestId,
        now,
      );

      return Object.freeze({
        subscriptionId: sub.id,
        category: sub.category,
        ownerType: sub.ownerType,
        persistedStatus: sub.status,
        effectiveStatus: evaluation.effectiveStatus,
        persistedTierCode: sub.plan.tierCode,
        effectiveTierCode: evaluation.effectiveTierCode,
        freeFallbackActive: evaluation.freeFallbackActive,
        restrictedWorkspaceRecoveryMode:
          evaluation.restrictedWorkspaceRecoveryMode,
        alwaysAllowedSafetyCapabilities: ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
        pendingUpgradePlanCode:
          sub.pendingUpgradePlanPrice?.plan.code ?? null,
        pendingDowngradePlanCode:
          sub.pendingDowngradePlanPrice?.plan.code ?? null,
        periodDisplayDhaka: formatBillingPeriodForDhaka(
          sub.currentPeriodStart,
          sub.currentPeriodEnd,
        ),
        currentPeriodStartIso: sub.currentPeriodStart.toISOString(),
        currentPeriodEndIso: sub.currentPeriodEnd.toISOString(),
        customAgreementRef: sub.customAgreementRef,
        customAgreedAmountMinor:
          sub.customAgreedAmountMinor !== null
            ? sub.customAgreedAmountMinor.toString()
            : null,
      });
    },
  );
}

/**
 * Activates `PATIENT_FREE` or `DOCTOR_FREE` directly without payment.
 * Rejects paid or enterprise tiers and rejects duplicate active subscriptions.
 */
export async function activateFreeSubscription(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = activateFreeSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid free subscription request.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  try {
    const result = await runOwnedSubscriptionTx(
      {
        actor: params.actor,
        category: data.category,
        organizationId: data.organizationId,
        accessMode: "MANAGE",
        requestId: params.requestId,
        prisma,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
      async (tx, owner) => {
        if (data.idempotencyKey) {
          const existingIdem = await tx.subscription.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
          });
          if (existingIdem) return existingIdem;
        }

        const plan = await tx.subscriptionPlan.findUnique({
          where: { code: data.planCode },
        });
        if (!plan || !plan.isActive) {
          throw new NotFoundError("Requested free plan was not found.");
        }
        assertPlanMatchesCategoryAndOwner(plan, owner);

        const activePrice = await tx.planPrice.findFirst({
          where: {
            planId: plan.id,
            billingInterval: data.billingInterval,
            currency: "BDT",
            pricingMode: "FREE",
            isActive: true,
          },
        });
        if (!activePrice) {
          throw new ValidationError("Selected plan is not a free-tier price.");
        }

        const latest = await loadLatestOwnerSubscription(tx, owner);
        if (latest) {
          const { sub: synced } = await lazilySyncInlineExpirationInTx(
            tx,
            latest,
            params.actor.userId,
            params.requestId,
            now,
          );
          if (
            synced.status === "INCOMPLETE" ||
            synced.status === "TRIALING" ||
            synced.status === "ACTIVE" ||
            synced.status === "PAST_DUE"
          ) {
            throw new ConflictError(
              `An effective ${owner.category} subscription (${synced.status}) already exists for this owner.`,
            );
          }
        }

        const anchorDay = now.getUTCDate();
        const periodEnd = computeBillingPeriodEndUtc(
          now,
          data.billingInterval,
          anchorDay,
        );

        const created = await tx.subscription.create({
          data: {
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            planId: plan.id,
            planPriceId: activePrice.id,
            status: "ACTIVE",
            billingInterval: data.billingInterval,
            billingAnchorDay: anchorDay,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            idempotencyKey: data.idempotencyKey ?? null,
            createdByUserId: params.actor.userId,
          },
        });

        await tx.subscriptionLifecycleEvent.create({
          data: {
            subscriptionId: created.id,
            tenantId: owner.tenantId,
            eventType: "CREATED_FREE",
            previousStatus: null,
            newStatus: "ACTIVE",
            toPlanPriceId: activePrice.id,
            netAmountMinor: 0n,
            actorUserId: params.actor.userId,
            idempotencyKey: data.idempotencyKey ?? null,
            requestId: params.requestId,
            metadata: { planCode: plan.code },
          },
        });

        return created;
      },
    );

    await recordAuthSecurityEvent({
      eventType: "ORG_SETTING_UPDATED",
      category: "SUBSCRIPTION",
      severity: "INFO",
      userId: params.actor.userId,
      tenantId: result.tenantId,
      targetType: "subscription",
      targetId: result.id,
      requestId: params.requestId,
      metadata: {
        action: "SUBSCRIPTION_FREE_ACTIVATED",
        category: result.category,
        planCode: data.planCode,
      },
      prisma,
    });

    return result;
  } catch (error) {
    if (isUniqueConstraintError(error) || isSerializationConflictError(error)) {
      throw new ConflictError(
        "Duplicate or concurrent active subscription creation rejected.",
      );
    }
    throw error;
  }
}

/**
 * Starts a time-bounded free trial on an eligible tier (`PLUS`, `PREMIUM_FAMILY`,
 * `PRO`, `ELITE`, `STARTER`, `BUSINESS`).
 * Enforces `subscription_trial_history` unique constraints so each `(owner, category)`
 * can receive AT MOST ONE trial across its lifetime (even across cancels/re-signups/races).
 */
export async function startTrialSubscription(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = startTrialSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid trial subscription request.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  try {
    const created = await runOwnedSubscriptionTx(
      {
        actor: params.actor,
        category: data.category,
        organizationId: data.organizationId,
        accessMode: "MANAGE",
        requestId: params.requestId,
        prisma,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
      async (tx, owner) => {
        if (data.idempotencyKey) {
          const existingIdem = await tx.subscription.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
          });
          if (existingIdem) return existingIdem;
        }

        const plan = await tx.subscriptionPlan.findUnique({
          where: { code: data.planCode },
        });
        if (!plan || !plan.isActive) {
          throw new NotFoundError("Subscription plan was not found.");
        }
        assertPlanMatchesCategoryAndOwner(plan, owner);

        if (!plan.trialEligible || plan.defaultTrialDays <= 0) {
          throw new ValidationError(
            `Plan "${plan.code}" is not eligible for a free trial.`,
          );
        }

        const priorTrial = await tx.subscriptionTrialHistory.findFirst({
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
        });
        if (priorTrial) {
          throw new ConflictError(
            `This ${owner.ownerType.toLowerCase()} has already redeemed its ${owner.category} trial allowance.`,
          );
        }

        const latest = await loadLatestOwnerSubscription(tx, owner);
        if (latest) {
          const { sub: synced } = await lazilySyncInlineExpirationInTx(
            tx,
            latest,
            params.actor.userId,
            params.requestId,
            now,
          );
          if (
            synced.status === "INCOMPLETE" ||
            synced.status === "TRIALING" ||
            synced.status === "ACTIVE" ||
            synced.status === "PAST_DUE"
          ) {
            throw new ConflictError(
              `Cannot start a new trial while an effective subscription (${synced.status}) is present.`,
            );
          }
        }

        const activePrice = await tx.planPrice.findFirst({
          where: {
            planId: plan.id,
            billingInterval: data.billingInterval,
            currency: "BDT",
            isActive: true,
          },
        });
        if (!activePrice || activePrice.pricingMode === "CUSTOM_QUOTE") {
          throw new ValidationError(
            "Trials require an active fixed commercial price.",
          );
        }

        const trialEnd = addDaysUtc(now, plan.defaultTrialDays);
        const subscription = await tx.subscription.create({
          data: {
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            planId: plan.id,
            planPriceId: activePrice.id,
            status: "TRIALING",
            billingInterval: data.billingInterval,
            billingAnchorDay: trialEnd.getUTCDate(),
            currentPeriodStart: now,
            currentPeriodEnd: trialEnd,
            trialStartsAt: now,
            trialEndsAt: trialEnd,
            idempotencyKey: data.idempotencyKey ?? null,
            createdByUserId: params.actor.userId,
          },
        });

        await tx.subscriptionTrialHistory.create({
          data: {
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            subscriptionId: subscription.id,
          },
        });

        await tx.subscriptionLifecycleEvent.create({
          data: {
            subscriptionId: subscription.id,
            tenantId: owner.tenantId,
            eventType: "TRIAL_STARTED",
            previousStatus: null,
            newStatus: "TRIALING",
            toPlanPriceId: activePrice.id,
            netAmountMinor: 0n,
            actorUserId: params.actor.userId,
            idempotencyKey: data.idempotencyKey ?? null,
            requestId: params.requestId,
            metadata: {
              planCode: plan.code,
              trialDays: plan.defaultTrialDays,
            },
          },
        });

        return subscription;
      },
    );

    await recordAuthSecurityEvent({
      eventType: "ORG_SETTING_UPDATED",
      category: "SUBSCRIPTION",
      severity: "INFO",
      userId: params.actor.userId,
      tenantId: created.tenantId,
      targetType: "subscription",
      targetId: created.id,
      requestId: params.requestId,
      metadata: {
        action: "SUBSCRIPTION_TRIAL_STARTED",
        category: created.category,
        planCode: data.planCode,
      },
      prisma,
    });

    return created;
  } catch (error) {
    if (isUniqueConstraintError(error) || isSerializationConflictError(error)) {
      throw new ConflictError(
        "Trial already redeemed or concurrent trial request conflict.",
      );
    }
    throw error;
  }
}

/**
 * Initiates a paid subscription checkout or mid-cycle upgrade request.
 *
 * Security & Correctness Invariants:
 * - New paid subscriptions remain in `INCOMPLETE` until verified payment confirmation
 *   (STEP 06D sandbox or STEP 11 live provider). Paid plans NEVER self-activate here.
 * - Upgrades preserve the existing valid `ACTIVE` or `TRIALING` subscription untouched
 *   and set `pendingUpgradePlanPriceId`, returning an exact integer BDT proration preview.
 * - Custom Enterprise (`CUSTOM_QUOTE`) strictly requires an authorized `customAgreement`
 *   with positive minor-unit amount (never zero-cost).
 */
export async function requestPaidSubscriptionCheckout(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<{
  readonly subscriptionId: string;
  readonly status: SubscriptionStatus;
  readonly pendingUpgradePlanCode: string | null;
  readonly awaitingPaymentConfirmation: true;
  readonly prorationPreview: UpgradeProrationPreview | null;
  readonly expectedChargeMinor: string;
}> {
  const parsed = requestPaidCheckoutSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid paid subscription request.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  try {
    return await runOwnedSubscriptionTx(
      {
        actor: params.actor,
        category: data.category,
        organizationId: data.organizationId,
        accessMode: "MANAGE",
        requestId: params.requestId,
        prisma,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
      async (tx, owner) => {
        const targetPlan = await tx.subscriptionPlan.findUnique({
          where: { code: data.planCode },
        });
        if (!targetPlan || !targetPlan.isActive) {
          throw new NotFoundError("Target subscription plan was not found.");
        }
        assertPlanMatchesCategoryAndOwner(targetPlan, owner);

        const targetPrice = await tx.planPrice.findFirst({
          where: {
            planId: targetPlan.id,
            billingInterval: data.billingInterval,
            currency: "BDT",
            isActive: true,
          },
        });
        if (!targetPrice || targetPrice.pricingMode === "FREE") {
          throw new ValidationError(
            "Target plan does not have an active paid or custom-quote price.",
          );
        }

        let customAgreementRef: string | null = null;
        let customAgreedAmountMinor: bigint | null = null;
        let targetPeriodMinor: bigint;

        if (targetPrice.pricingMode === "CUSTOM_QUOTE") {
          if (!data.customAgreement) {
            throw new ValidationError(
              "Custom enterprise plans require an authorized pricing agreement reference and positive agreed amount.",
            );
          }
          customAgreementRef = data.customAgreement.agreementRef;
          customAgreedAmountMinor = BigInt(
            data.customAgreement.agreedAmountMinor,
          );
          if (customAgreedAmountMinor <= 0n) {
            throw new ValidationError(
              "Custom enterprise agreed amount must be strictly positive (never zero-cost).",
            );
          }
          targetPeriodMinor = customAgreedAmountMinor;
        } else {
          if (
            targetPrice.unitAmountMinor === null ||
            targetPrice.unitAmountMinor <= 0n
          ) {
            throw new ValidationError("Fixed paid price must be positive.");
          }
          targetPeriodMinor = targetPrice.unitAmountMinor;
        }

        if (data.idempotencyKey) {
          const existingByIdem = await tx.subscription.findUnique({
            where: { idempotencyKey: data.idempotencyKey },
            include: { pendingUpgradePlanPrice: { include: { plan: true } } },
          });
          if (existingByIdem) {
            return {
              subscriptionId: existingByIdem.id,
              status: existingByIdem.status,
              pendingUpgradePlanCode:
                existingByIdem.pendingUpgradePlanPrice?.plan.code ?? null,
              awaitingPaymentConfirmation: true as const,
              prorationPreview: null,
              expectedChargeMinor: targetPeriodMinor.toString(),
            };
          }
        }

        const latest = await loadLatestOwnerSubscription(tx, owner);
        if (latest) {
          const { sub: synced } = await lazilySyncInlineExpirationInTx(
            tx,
            latest,
            params.actor.userId,
            params.requestId,
            now,
          );

          if (synced.status === "ACTIVE" || synced.status === "TRIALING") {
            const currentRank = getPlanTierRank(
              synced.category,
              synced.plan.tierCode,
            );
            const targetRank = getPlanTierRank(
              targetPlan.category,
              targetPlan.tierCode,
            );

            if (targetRank < currentRank) {
              throw new ConflictError(
                "Lower tiers must use scheduled downgrade at period end rather than immediate upgrade checkout.",
              );
            }
            if (
              targetRank === currentRank &&
              synced.billingInterval === data.billingInterval &&
              synced.status === "ACTIVE"
            ) {
              throw new ConflictError(
                "Subscription is already active on this plan and interval.",
              );
            }

            // Preserve existing valid ACTIVE/TRIALING subscription while upgrade awaits payment
            const currentMinor =
              synced.status === "TRIALING"
                ? 0n
                : (synced.customAgreedAmountMinor ??
                  synced.planPrice?.unitAmountMinor ??
                  0n);

            const proration =
              synced.status === "ACTIVE"
                ? calculateUpgradeProrationPreview({
                    currentPeriodStart: synced.currentPeriodStart,
                    currentPeriodEnd: synced.currentPeriodEnd,
                    effectiveAt: now,
                    currentPeriodAmountMinor: currentMinor,
                    targetPeriodAmountMinor: targetPeriodMinor,
                  })
                : null;

            const expectedCharge =
              proration !== null
                ? proration.netDueNowMinor
                : targetPeriodMinor.toString();

            const updated = await tx.subscription.update({
              where: { id: synced.id },
              data: {
                pendingUpgradePlanPriceId: targetPrice.id,
                ...(customAgreementRef
                  ? { customAgreementRef, customAgreedAmountMinor }
                  : {}),
              },
            });

            await tx.subscriptionLifecycleEvent.create({
              data: {
                subscriptionId: updated.id,
                tenantId: owner.tenantId,
                eventType: "UPGRADE_REQUESTED",
                previousStatus: synced.status,
                newStatus: synced.status,
                fromPlanPriceId: synced.planPriceId,
                toPlanPriceId: targetPrice.id,
                ...(proration
                  ? {
                      prorationCreditMinor: BigInt(proration.unusedCreditMinor),
                      prorationChargeMinor: BigInt(
                        proration.targetRemainingChargeMinor,
                      ),
                      netAmountMinor: BigInt(proration.netDueNowMinor),
                    }
                  : { netAmountMinor: targetPeriodMinor }),
                actorUserId: params.actor.userId,
                idempotencyKey: data.idempotencyKey ?? null,
                requestId: params.requestId,
                metadata: {
                  targetPlanCode: targetPlan.code,
                  awaitingPaymentConfirmation: true,
                },
              },
            });

            return {
              subscriptionId: updated.id,
              status: updated.status,
              pendingUpgradePlanCode: targetPlan.code,
              awaitingPaymentConfirmation: true as const,
              prorationPreview: proration,
              expectedChargeMinor: expectedCharge,
            };
          }

          if (synced.status === "INCOMPLETE" || synced.status === "PAST_DUE") {
            throw new ConflictError(
              `An existing ${synced.status} subscription already exists; complete payment confirmation or cancel it first.`,
            );
          }
        }

        const anchorDay = now.getUTCDate();
        const periodEnd = computeBillingPeriodEndUtc(
          now,
          data.billingInterval,
          anchorDay,
        );

        const created = await tx.subscription.create({
          data: {
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            planId: targetPlan.id,
            planPriceId: targetPrice.id,
            status: "INCOMPLETE",
            billingInterval: data.billingInterval,
            billingAnchorDay: anchorDay,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            customAgreementRef,
            customAgreedAmountMinor,
            idempotencyKey: data.idempotencyKey ?? null,
            createdByUserId: params.actor.userId,
          },
        });

        await tx.subscriptionLifecycleEvent.create({
          data: {
            subscriptionId: created.id,
            tenantId: owner.tenantId,
            eventType: "CHECKOUT_REQUESTED",
            previousStatus: null,
            newStatus: "INCOMPLETE",
            toPlanPriceId: targetPrice.id,
            netAmountMinor: targetPeriodMinor,
            actorUserId: params.actor.userId,
            idempotencyKey: data.idempotencyKey ?? null,
            requestId: params.requestId,
            metadata: {
              planCode: targetPlan.code,
              awaitingPaymentConfirmation: true,
            },
          },
        });

        return {
          subscriptionId: created.id,
          status: created.status,
          pendingUpgradePlanCode: null,
          awaitingPaymentConfirmation: true as const,
          prorationPreview: null,
          expectedChargeMinor: targetPeriodMinor.toString(),
        };
      },
    );
  } catch (error) {
    if (isUniqueConstraintError(error) || isSerializationConflictError(error)) {
      throw new ConflictError(
        "Concurrent subscription checkout conflict; please retry.",
      );
    }
    throw error;
  }
}

/**
 * Transaction-composable verified payment settlement activation/upgrade helper.
 * Assumes caller has already enforced authorization + trusted settlement verification.
 */
export async function confirmPaidSubscriptionActivationInTx(
  tx: TenantTransactionClient,
  params: {
    readonly actorUserId: string;
    readonly subscriptionId: string;
    readonly paymentConfirmationRef: string;
    readonly now?: Date;
    readonly idempotencyKey?: string;
    readonly requestId: string;
  },
) {
  const now = params.now ?? new Date();
  const sub = await tx.subscription.findUnique({
    where: { id: params.subscriptionId },
    include: {
      plan: true,
      planPrice: true,
      pendingUpgradePlanPrice: { include: { plan: true } },
    },
  });
  if (!sub) {
    throw new NotFoundError("Subscription was not found.");
  }

  if (params.idempotencyKey) {
    const duplicate = await tx.subscriptionLifecycleEvent.findFirst({
      where: {
        subscriptionId: sub.id,
        idempotencyKey: params.idempotencyKey,
      },
    });
    if (duplicate) return sub;
  }

  if (sub.pendingUpgradePlanPriceId && sub.pendingUpgradePlanPrice) {
    const targetPrice = sub.pendingUpgradePlanPrice;
    const periodEnd = computeBillingPeriodEndUtc(
      now,
      targetPrice.billingInterval,
      sub.billingAnchorDay,
    );

    const updated = await tx.subscription.update({
      where: { id: sub.id },
      data: {
        planId: targetPrice.planId,
        planPriceId: targetPrice.id,
        pendingUpgradePlanPriceId: null,
        pendingDowngradePlanPriceId: null,
        billingInterval: targetPrice.billingInterval,
        status: "ACTIVE",
        gracePeriodEndsAt: null,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
    });

    const finalizedCoupons = await finalizeReservedCouponsForSubscriptionInTx(
      tx,
      {
        subscriptionId: sub.id,
        now,
      },
    );

    await tx.subscriptionLifecycleEvent.create({
      data: {
        subscriptionId: sub.id,
        tenantId: sub.tenantId,
        eventType: "UPGRADE_CONFIRMED",
        previousStatus: sub.status,
        newStatus: "ACTIVE",
        fromPlanPriceId: sub.planPriceId,
        toPlanPriceId: targetPrice.id,
        actorUserId: params.actorUserId,
        idempotencyKey: params.idempotencyKey ?? null,
        requestId: params.requestId,
        metadata: {
          paymentConfirmationRef: params.paymentConfirmationRef,
          finalizedCoupons,
        },
      },
    });

    await writeSecurityAuditInTransaction(tx, {
      eventType: "ORG_SETTING_UPDATED",
      category: "SUBSCRIPTION",
      severity: "INFO",
      userId: params.actorUserId,
      tenantId: sub.tenantId,
      targetType: "subscription",
      targetId: sub.id,
      actorScope: "SYSTEM",
      requestId: params.requestId,
      metadata: {
        operation: "SUBSCRIPTION_UPGRADE_PAYMENT_CONFIRMED",
        paymentConfirmationRef: params.paymentConfirmationRef,
        finalizedCoupons,
      },
    });

    return updated;
  }

  if (sub.planPrice.pricingMode === "FREE") {
    throw new ValidationError(
      "Free plans cannot be processed through paid settlement confirmation.",
    );
  }

  assertValidSubscriptionTransition(sub.status, "ACTIVE");
  const periodEnd = computeBillingPeriodEndUtc(
    now,
    sub.billingInterval,
    sub.billingAnchorDay,
  );

  const activated = await tx.subscription.update({
    where: { id: sub.id },
    data: {
      status: "ACTIVE",
      gracePeriodEndsAt: null,
      expiresAt: null,
      cancelAtPeriodEnd: false,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    },
  });

  const finalizedCoupons = await finalizeReservedCouponsForSubscriptionInTx(
    tx,
    {
      subscriptionId: sub.id,
      now,
    },
  );

  await tx.subscriptionLifecycleEvent.create({
    data: {
      subscriptionId: sub.id,
      tenantId: sub.tenantId,
      eventType: "PAYMENT_CONFIRMED",
      previousStatus: sub.status,
      newStatus: "ACTIVE",
      toPlanPriceId: sub.planPriceId,
      actorUserId: params.actorUserId,
      idempotencyKey: params.idempotencyKey ?? null,
      requestId: params.requestId,
      metadata: {
        paymentConfirmationRef: params.paymentConfirmationRef,
        finalizedCoupons,
      },
    },
  });

  await writeSecurityAuditInTransaction(tx, {
    eventType: "ORG_SETTING_UPDATED",
    category: "SUBSCRIPTION",
    severity: "INFO",
    userId: params.actorUserId,
    tenantId: sub.tenantId,
    targetType: "subscription",
    targetId: sub.id,
    actorScope: "SYSTEM",
    requestId: params.requestId,
    metadata: {
      operation: "SUBSCRIPTION_PAYMENT_CONFIRMED",
      paymentConfirmationRef: params.paymentConfirmationRef,
      finalizedCoupons,
    },
  });

  return activated;
}

/**
 * Verified payment settlement confirmation boundary.
 * Transitions `INCOMPLETE`/`PAST_DUE` -> `ACTIVE`, or finalizes a pending mid-cycle
 * upgrade (`pendingUpgradePlanPriceId`). Restricted to MFA + recent-auth
 * verified finance admins (or internal STEP 06D/11 atomic settlement services) so end
 * users can NEVER self-activate paid tiers without verified confirmation.
 */
export async function confirmPaidSubscriptionActivation(params: {
  readonly actor: VerifiedAuthActor;
  readonly subscriptionId: string;
  readonly paymentConfirmationRef: string;
  readonly now?: Date;
  readonly idempotencyKey?: string;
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

  if (
    !params.paymentConfirmationRef ||
    params.paymentConfirmationRef.trim().length < 4
  ) {
    throw new ValidationError("Valid paymentConfirmationRef is required.");
  }

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) =>
        confirmPaidSubscriptionActivationInTx(tx, {
          actorUserId: params.actor.userId,
          subscriptionId: params.subscriptionId,
          paymentConfirmationRef: params.paymentConfirmationRef,
          ...(params.now ? { now: params.now } : {}),
          ...(params.idempotencyKey
            ? { idempotencyKey: params.idempotencyKey }
            : {}),
          requestId: params.requestId,
        }),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError("Concurrent payment confirmation conflict.");
    }
    throw error;
  }
}

/**
 * Schedules a downgrade at `currentPeriodEnd` without stripping paid entitlements early.
 * Strictly blocks cross-category targets.
 */
export async function scheduleDowngrade(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = scheduleDowngradeSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid downgrade schedule request.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  return runOwnedSubscriptionTx(
    {
      actor: params.actor,
      category: data.category,
      organizationId: data.organizationId,
      accessMode: "MANAGE",
      requestId: params.requestId,
      prisma,
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
    async (tx, owner) => {
      const sub = await tx.subscription.findUnique({
        where: { id: data.subscriptionId },
        include: { plan: true },
      });
      if (!sub || sub.category !== owner.category) {
        throw new NotFoundError("Subscription was not found.");
      }

      if (sub.status !== "ACTIVE" && sub.status !== "TRIALING") {
        throw new ConflictError(
          `Cannot schedule downgrade from status "${sub.status}".`,
        );
      }

      const targetPlan = await tx.subscriptionPlan.findUnique({
        where: { code: data.targetPlanCode },
      });
      if (!targetPlan || !targetPlan.isActive) {
        throw new NotFoundError("Target plan was not found.");
      }
      assertPlanMatchesCategoryAndOwner(targetPlan, owner);

      const currentRank = getPlanTierRank(sub.category, sub.plan.tierCode);
      const targetRank = getPlanTierRank(
        targetPlan.category,
        targetPlan.tierCode,
      );
      if (targetRank >= currentRank) {
        throw new ValidationError(
          "Scheduled downgrade target must be a lower tier within the same category.",
        );
      }

      const targetInterval: BillingInterval =
        data.targetBillingInterval ?? sub.billingInterval;
      const targetPrice = await tx.planPrice.findFirst({
        where: {
          planId: targetPlan.id,
          billingInterval: targetInterval,
          currency: "BDT",
          isActive: true,
        },
      });
      if (!targetPrice) {
        throw new NotFoundError("Active target plan price was not found.");
      }

      const updated = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          pendingDowngradePlanPriceId: targetPrice.id,
          pendingUpgradePlanPriceId: null,
        },
      });

      await tx.subscriptionLifecycleEvent.create({
        data: {
          subscriptionId: sub.id,
          tenantId: owner.tenantId,
          eventType: "DOWNGRADE_SCHEDULED",
          previousStatus: sub.status,
          newStatus: sub.status,
          fromPlanPriceId: sub.planPriceId,
          toPlanPriceId: targetPrice.id,
          actorUserId: params.actor.userId,
          idempotencyKey: data.idempotencyKey ?? null,
          requestId: params.requestId,
          metadata: {
            targetPlanCode: targetPlan.code,
            effectiveAt: sub.currentPeriodEnd.toISOString(),
          },
        },
      });

      return updated;
    },
  );
}

/**
 * Cancels immediately or sets `cancelAtPeriodEnd = true`.
 * Customer records and workspace data are NEVER deleted.
 */
export async function cancelSubscription(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = cancelSubscriptionSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid cancellation request.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  return runOwnedSubscriptionTx(
    {
      actor: params.actor,
      category: data.category,
      organizationId: data.organizationId,
      accessMode: "MANAGE",
      requestId: params.requestId,
      prisma,
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
    async (tx, owner) => {
      const sub = await tx.subscription.findUnique({
        where: { id: data.subscriptionId },
      });
      if (!sub || sub.category !== owner.category) {
        throw new NotFoundError("Subscription was not found.");
      }

      if (data.immediate) {
        assertValidSubscriptionTransition(sub.status, "CANCELED");
        const updated = await tx.subscription.update({
          where: { id: sub.id },
          data: {
            status: "CANCELED",
            cancelAtPeriodEnd: false,
            canceledAt: now,
            cancellationReason: data.reason,
            pendingUpgradePlanPriceId: null,
            pendingDowngradePlanPriceId: null,
          },
        });

        await tx.subscriptionLifecycleEvent.create({
          data: {
            subscriptionId: sub.id,
            tenantId: owner.tenantId,
            eventType: "CANCELED",
            previousStatus: sub.status,
            newStatus: "CANCELED",
            actorUserId: params.actor.userId,
            idempotencyKey: data.idempotencyKey ?? null,
            requestId: params.requestId,
            metadata: { reason: data.reason, immediate: true },
          },
        });
        return updated;
      }

      if (sub.status === "CANCELED" || sub.status === "EXPIRED") {
        throw new ConflictError(
          `Subscription is already "${sub.status}" and cannot schedule end-of-period cancellation.`,
        );
      }

      const updated = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          cancelAtPeriodEnd: true,
          cancellationReason: data.reason,
        },
      });

      await tx.subscriptionLifecycleEvent.create({
        data: {
          subscriptionId: sub.id,
          tenantId: owner.tenantId,
          eventType: "CANCEL_SCHEDULED",
          previousStatus: sub.status,
          newStatus: sub.status,
          actorUserId: params.actor.userId,
          idempotencyKey: data.idempotencyKey ?? null,
          requestId: params.requestId,
          metadata: {
            reason: data.reason,
            effectiveAt: sub.currentPeriodEnd.toISOString(),
          },
        },
      });

      return updated;
    },
  );
}

/**
 * Transitions `ACTIVE`/`TRIALING` subscription into `PAST_DUE` with a deterministic
 * UTC grace window (default 7 days).
 */
export async function markSubscriptionPastDueAndGrace(params: {
  readonly actor: VerifiedAuthActor;
  readonly subscriptionId: string;
  readonly graceDays?: number;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    { requestId: params.requestId, prisma },
  );

  const now = params.now ?? new Date();
  const graceDays = params.graceDays ?? DEFAULT_GRACE_PERIOD_DAYS;
  const graceEnds = addDaysUtc(now, graceDays);

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const sub = await tx.subscription.findUnique({
        where: { id: params.subscriptionId },
      });
      if (!sub) {
        throw new NotFoundError("Subscription was not found.");
      }
      assertValidSubscriptionTransition(sub.status, "PAST_DUE");

      const updated = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: "PAST_DUE",
          gracePeriodEndsAt: graceEnds,
        },
      });

      await tx.subscriptionLifecycleEvent.create({
        data: {
          subscriptionId: sub.id,
          tenantId: sub.tenantId,
          eventType: "GRACE_STARTED",
          previousStatus: sub.status,
          newStatus: "PAST_DUE",
          actorUserId: params.actor.userId,
          requestId: params.requestId,
          metadata: {
            gracePeriodEndsAt: graceEnds.toISOString(),
          },
        },
      });

      return updated;
    },
  );
}

/**
 * Renews a subscription using calendar-aware UTC months/years preserving `billingAnchorDay`.
 * Applies scheduled downgrades (`pendingDowngradePlanPriceId`) or honors `cancelAtPeriodEnd`.
 */
export async function renewSubscriptionInTx(
  tx: TenantTransactionClient,
  params: {
    readonly actorUserId: string;
    readonly subscriptionId: string;
    readonly now?: Date;
    readonly requestId: string;
  },
) {
  const now = params.now ?? new Date();
  const sub = await tx.subscription.findUnique({
    where: { id: params.subscriptionId },
    include: {
      pendingDowngradePlanPrice: true,
    },
  });
  if (!sub) {
    throw new NotFoundError("Subscription was not found.");
  }

  if (sub.cancelAtPeriodEnd) {
    assertValidSubscriptionTransition(sub.status, "CANCELED");
    const canceled = await tx.subscription.update({
      where: { id: sub.id },
      data: {
        status: "CANCELED",
        canceledAt: now,
        cancelAtPeriodEnd: false,
        pendingDowngradePlanPriceId: null,
        pendingUpgradePlanPriceId: null,
      },
    });
    await tx.subscriptionLifecycleEvent.create({
      data: {
        subscriptionId: sub.id,
        tenantId: sub.tenantId,
        eventType: "CANCELED",
        previousStatus: sub.status,
        newStatus: "CANCELED",
        actorUserId: params.actorUserId,
        requestId: params.requestId,
        metadata: { honoredCancelAtPeriodEnd: true },
      },
    });
    return canceled;
  }

  if (sub.status !== "ACTIVE" && sub.status !== "PAST_DUE") {
    throw new ConflictError(
      `Cannot renew subscription from status "${sub.status}".`,
    );
  }

  const nextPrice = sub.pendingDowngradePlanPrice;
  const nextPlanId = nextPrice ? nextPrice.planId : sub.planId;
  const nextPlanPriceId = nextPrice ? nextPrice.id : sub.planPriceId;
  const nextInterval = nextPrice ? nextPrice.billingInterval : sub.billingInterval;

  const nextStart = sub.currentPeriodEnd;
  const nextEnd =
    nextInterval === "ANNUAL"
      ? addCalendarYearsUtc(nextStart, 1, sub.billingAnchorDay)
      : computeBillingPeriodEndUtc(nextStart, nextInterval, sub.billingAnchorDay);

  const updated = await tx.subscription.update({
    where: { id: sub.id },
    data: {
      status: "ACTIVE",
      planId: nextPlanId,
      planPriceId: nextPlanPriceId,
      billingInterval: nextInterval,
      pendingDowngradePlanPriceId: null,
      gracePeriodEndsAt: null,
      currentPeriodStart: nextStart,
      currentPeriodEnd: nextEnd,
    },
  });

  await tx.subscriptionLifecycleEvent.create({
    data: {
      subscriptionId: sub.id,
      tenantId: sub.tenantId,
      eventType: nextPrice ? "DOWNGRADE_APPLIED" : "RENEWED",
      previousStatus: sub.status,
      newStatus: "ACTIVE",
      fromPlanPriceId: sub.planPriceId,
      toPlanPriceId: nextPlanPriceId,
      actorUserId: params.actorUserId,
      requestId: params.requestId,
      metadata: {
        nextPeriodStart: nextStart.toISOString(),
        nextPeriodEnd: nextEnd.toISOString(),
        billingAnchorDay: sub.billingAnchorDay,
      },
    },
  });

  return updated;
}

export async function renewSubscription(params: {
  readonly actor: VerifiedAuthActor;
  readonly subscriptionId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    { requestId: params.requestId, prisma },
  );

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) =>
      renewSubscriptionInTx(tx, {
        actorUserId: params.actor.userId,
        subscriptionId: params.subscriptionId,
        ...(params.now ? { now: params.now } : {}),
        requestId: params.requestId,
      }),
  );
}

/**
 * Transitions an eligible subscription into `EXPIRED` without deleting customer data.
 */
export async function expireSubscription(params: {
  readonly actor: VerifiedAuthActor;
  readonly subscriptionId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    { requestId: params.requestId, prisma },
  );
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const sub = await tx.subscription.findUnique({
        where: { id: params.subscriptionId },
      });
      if (!sub) {
        throw new NotFoundError("Subscription was not found.");
      }
      assertValidSubscriptionTransition(sub.status, "EXPIRED");

      const updated = await tx.subscription.update({
        where: { id: sub.id },
        data: {
          status: "EXPIRED",
          expiresAt: now,
          pendingUpgradePlanPriceId: null,
        },
      });

      await tx.subscriptionLifecycleEvent.create({
        data: {
          subscriptionId: sub.id,
          tenantId: sub.tenantId,
          eventType: "EXPIRED",
          previousStatus: sub.status,
          newStatus: "EXPIRED",
          actorUserId: params.actor.userId,
          requestId: params.requestId,
          metadata: { customerDataPreserved: true },
        },
      });

      return updated;
    },
  );
}

/**
 * Reactivates an `EXPIRED` or `CANCELED` subscription cleanly:
 * - Free plans reactivate directly into `ACTIVE`.
 * - Paid/custom plans transition to `INCOMPLETE` awaiting verified payment confirmation.
 */
export async function reactivateSubscription(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly subscriptionId: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  try {
    return await runOwnedSubscriptionTx(
      {
        actor: params.actor,
        category: params.category,
        organizationId: params.organizationId,
        accessMode: "MANAGE",
        requestId: params.requestId,
        prisma,
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
      async (tx, owner) => {
        const sub = await tx.subscription.findUnique({
          where: { id: params.subscriptionId },
          include: { planPrice: true },
        });
        if (!sub || sub.category !== owner.category) {
          throw new NotFoundError("Subscription was not found.");
        }

        if (sub.status !== "EXPIRED" && sub.status !== "CANCELED") {
          throw new ConflictError(
            `Only EXPIRED or CANCELED subscriptions can be reactivated (current: ${sub.status}).`,
          );
        }

        const nextStatus: SubscriptionStatus =
          sub.planPrice.pricingMode === "FREE" ? "ACTIVE" : "INCOMPLETE";
        assertValidSubscriptionTransition(sub.status, nextStatus);

        const anchorDay = now.getUTCDate();
        const periodEnd = computeBillingPeriodEndUtc(
          now,
          sub.billingInterval,
          anchorDay,
        );

        const updated = await tx.subscription.update({
          where: { id: sub.id },
          data: {
            status: nextStatus,
            cancelAtPeriodEnd: false,
            canceledAt: null,
            expiresAt: null,
            gracePeriodEndsAt: null,
            billingAnchorDay: anchorDay,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          },
        });

        await tx.subscriptionLifecycleEvent.create({
          data: {
            subscriptionId: sub.id,
            tenantId: owner.tenantId,
            eventType: "REACTIVATED",
            previousStatus: sub.status,
            newStatus: nextStatus,
            toPlanPriceId: sub.planPriceId,
            actorUserId: params.actor.userId,
            requestId: params.requestId,
            metadata: {
              awaitingPaymentConfirmation: nextStatus === "INCOMPLETE",
            },
          },
        });

        return updated;
      },
    );
  } catch (error) {
    if (isUniqueConstraintError(error) || isSerializationConflictError(error)) {
      throw new ConflictError(
        "Cannot reactivate while another effective subscription exists in this category.",
      );
    }
    throw error;
  }
}

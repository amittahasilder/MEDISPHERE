import "server-only";
import {
  Prisma,
  type BillingInterval,
  type CouponDiscountType,
  type PricingMode,
  type PrismaClient,
  type SubscriptionCategory,
} from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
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
import { applyBasisPoints, bdtFromPaisa } from "@/platform/money";
import { type OwnerScopeTarget } from "./entitlement-service";

const COUPON_CODE_REGEX = /^[A-Z0-9_-]{3,64}$/;

export function normalizeCouponCode(rawCode: string): string {
  const normalized = rawCode.trim().toUpperCase();
  if (!COUPON_CODE_REGEX.test(normalized)) {
    throw new ValidationError(
      "Coupon code must be 3–64 characters containing only letters, numbers, '-' or '_'.",
    );
  }
  return normalized;
}

export interface CouponDiscountCalculation {
  readonly originalAmountMinor: bigint;
  readonly discountAmountMinor: bigint;
  readonly finalAmountMinor: bigint;
  readonly roundingMode: "HALF_EVEN";
}

/**
 * Pure integer `BigInt` coupon discount calculator using `HALF_EVEN` rounding.
 *
 * Invariants:
 * - Never applies to `FREE` plans (`originalAmountMinor <= 0n`).
 * - Never allows discount to exceed the eligible charge (`finalAmountMinor >= 0n`).
 * - Never allows a `CUSTOM_QUOTE` enterprise quotation price to become zero (`finalAmountMinor > 0n`).
 */
export function calculateCouponDiscount(params: {
  readonly discountType: CouponDiscountType;
  readonly discountBps: number | null;
  readonly discountMinor: bigint | null;
  readonly maxDiscountMinor: bigint | null;
  readonly pricingMode: PricingMode;
  readonly originalAmountMinor: bigint;
}): CouponDiscountCalculation {
  if (params.pricingMode === "FREE" || params.originalAmountMinor <= 0n) {
    throw new ValidationError(
      "Coupons cannot be applied to zero-cost FREE plans.",
    );
  }

  let rawDiscount: bigint;
  if (params.discountType === "PERCENTAGE_BPS") {
    if (
      params.discountBps === null ||
      !Number.isInteger(params.discountBps) ||
      params.discountBps < 1 ||
      params.discountBps > 10_000
    ) {
      throw new ValidationError(
        "Percentage coupon requires integer basis points between 1 and 10000.",
      );
    }
    rawDiscount = applyBasisPoints(
      bdtFromPaisa(params.originalAmountMinor),
      BigInt(params.discountBps),
      "HALF_EVEN",
    ).paisa;
  } else {
    if (params.discountMinor === null || params.discountMinor <= 0n) {
      throw new ValidationError(
        "Fixed coupon requires a positive integer minor-unit BDT amount.",
      );
    }
    rawDiscount = params.discountMinor;
  }

  if (params.maxDiscountMinor !== null && rawDiscount > params.maxDiscountMinor) {
    rawDiscount = params.maxDiscountMinor;
  }

  const cappedDiscount =
    rawDiscount > params.originalAmountMinor
      ? params.originalAmountMinor
      : rawDiscount;
  const finalAmountMinor = params.originalAmountMinor - cappedDiscount;

  if (params.pricingMode === "CUSTOM_QUOTE" && finalAmountMinor <= 0n) {
    throw new ValidationError(
      "Custom enterprise quotation prices cannot be reduced to zero through coupon processing.",
    );
  }

  return Object.freeze({
    originalAmountMinor: params.originalAmountMinor,
    discountAmountMinor: cappedDiscount,
    finalAmountMinor,
    roundingMode: "HALF_EVEN",
  });
}

const createCouponSchema = z.object({
  code: z.string().trim().min(3).max(64),
  displayName: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  discountType: z.enum(["PERCENTAGE_BPS", "FIXED_BDT_MINOR"]),
  discountBps: z.number().int().min(1).max(10_000).optional(),
  discountMinor: z
    .union([z.bigint(), z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)])
    .optional(),
  validFrom: z.coerce.date(),
  validUntil: z.coerce.date().nullable().optional(),
  restrictedCategory: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]).nullable().optional(),
  eligiblePlanCodes: z.array(z.string().trim().min(2).max(60)).default([]),
  eligibleIntervals: z.array(z.enum(["MONTHLY", "ANNUAL"])).default([]),
  minPurchaseMinor: z
    .union([z.bigint(), z.number().int().nonnegative(), z.string().regex(/^\d+$/), z.null()])
    .optional(),
  maxDiscountMinor: z
    .union([z.bigint(), z.number().int().positive(), z.string().regex(/^[1-9]\d*$/), z.null()])
    .optional(),
  maxGlobalRedemptions: z.number().int().positive().nullable().optional(),
  maxPerOwnerRedemptions: z.number().int().positive().nullable().optional(),
  firstPurchaseOnly: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

const toggleCouponSchema = z.object({
  code: z.string().trim().min(3).max(64),
  isActive: z.boolean(),
});

const validateCouponSchema = z.object({
  code: z.string().trim().min(3).max(64),
  category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
  organizationId: z.string().uuid().optional(),
  planCode: z.string().trim().min(3).max(60),
  billingInterval: z.enum(["MONTHLY", "ANNUAL"]),
  customAgreedAmountMinor: z
    .union([z.bigint(), z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)])
    .optional(),
});

const reserveCouponSchema = z.object({
  code: z.string().trim().min(3).max(64),
  subscriptionId: z.string().uuid(),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
});

const releaseCouponSchema = z.object({
  redemptionId: z.string().uuid(),
  reason: z.string().trim().min(3).max(300).default("Checkout reservation released"),
});

/**
 * Creates a promotional discount coupon.
 * Restricted strictly to MFA + recent-auth verified `FINANCE_ADMIN` / `SUPER_ADMIN`.
 */
export async function createCoupon(params: {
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

  const parsed = createCouponSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid coupon configuration.",
    );
  }

  const data = parsed.data;
  const code = normalizeCouponCode(data.code);

  let discountBps: number | null = null;
  let discountMinor: bigint | null = null;

  if (data.discountType === "PERCENTAGE_BPS") {
    if (data.discountBps === undefined || data.discountMinor !== undefined) {
      throw new ValidationError(
        "PERCENTAGE_BPS coupon requires discountBps and must omit discountMinor.",
      );
    }
    discountBps = data.discountBps;
  } else {
    if (data.discountMinor === undefined || data.discountBps !== undefined) {
      throw new ValidationError(
        "FIXED_BDT_MINOR coupon requires discountMinor and must omit discountBps.",
      );
    }
    discountMinor = BigInt(data.discountMinor);
  }

  const validUntil = data.validUntil ?? null;
  if (validUntil && validUntil.getTime() <= data.validFrom.getTime()) {
    throw new ValidationError("Coupon validUntil must be strictly after validFrom.");
  }

  const minPurchaseMinor =
    data.minPurchaseMinor !== undefined && data.minPurchaseMinor !== null
      ? BigInt(data.minPurchaseMinor)
      : null;
  const maxDiscountMinor =
    data.maxDiscountMinor !== undefined && data.maxDiscountMinor !== null
      ? BigInt(data.maxDiscountMinor)
      : null;

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
        const created = await tx.coupon.create({
          data: {
            code,
            displayName: data.displayName,
            description: data.description ?? null,
            discountType: data.discountType,
            discountBps,
            discountMinor,
            validFrom: data.validFrom,
            validUntil,
            restrictedCategory: data.restrictedCategory ?? null,
            eligiblePlanCodes: data.eligiblePlanCodes,
            eligibleIntervals: data.eligibleIntervals,
            minPurchaseMinor,
            maxDiscountMinor,
            maxGlobalRedemptions: data.maxGlobalRedemptions ?? null,
            maxPerOwnerRedemptions: data.maxPerOwnerRedemptions ?? null,
            firstPurchaseOnly: data.firstPurchaseOnly,
            isActive: data.isActive,
            createdByUserId: params.actor.userId,
            ...(data.isActive ? {} : { deactivatedAt: new Date() }),
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "SUBSCRIPTION",
          severity: "WARNING",
          userId: params.actor.userId,
          tenantId: null,
          targetType: "coupon",
          targetId: created.id,
          actorScope: "PLATFORM_ADMIN",
          requestId: params.requestId,
          metadata: {
            operation: "COUPON_CREATED",
            code,
            discountType: data.discountType,
          },
        });

        return created;
      },
    );
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ConflictError(`Coupon code "${code}" already exists.`);
    }
    throw error;
  }
}

export async function setCouponActiveState(params: {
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

  const parsed = toggleCouponSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid coupon toggle payload.",
    );
  }

  const code = normalizeCouponCode(parsed.data.code);

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const coupon = await tx.coupon.findUnique({ where: { code } });
      if (!coupon) {
        throw new NotFoundError(`Coupon "${code}" was not found.`);
      }

      const updated = await tx.coupon.update({
        where: { id: coupon.id },
        data: {
          isActive: parsed.data.isActive,
          deactivatedAt: parsed.data.isActive ? null : new Date(),
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "SUBSCRIPTION",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: null,
        targetType: "coupon",
        targetId: updated.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: parsed.data.isActive ? "COUPON_ACTIVATED" : "COUPON_DEACTIVATED",
          code,
        },
      });

      return updated;
    },
  );
}

async function authorizeCouponOwnerTarget(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly requestId: string;
  readonly prisma: PrismaClient;
}): Promise<OwnerScopeTarget> {
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  if (params.category === "PATIENT" || params.category === "DOCTOR") {
    return {
      ownerType: "USER",
      ownerUserId: params.actor.userId,
      ownerOrganizationId: null,
      tenantId: null,
      category: params.category,
    };
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_MANAGE,
    {
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      requestId: params.requestId,
      prisma: params.prisma,
    },
    async (_tx, orgCtx) => ({
      ownerType: "ORGANIZATION" as const,
      ownerUserId: null,
      ownerOrganizationId: orgCtx.organizationId,
      tenantId: orgCtx.tenantId,
      category: "ENTERPRISE" as const,
    }),
  );
}

async function checkCouponEligibilityInTx(
  tx: TenantTransactionClient,
  params: {
    readonly coupon: {
      id: string;
      code: string;
      displayName: string;
      discountType: CouponDiscountType;
      discountBps: number | null;
      discountMinor: bigint | null;
      validFrom: Date;
      validUntil: Date | null;
      restrictedCategory: SubscriptionCategory | null;
      eligiblePlanCodes: string[];
      eligibleIntervals: BillingInterval[];
      minPurchaseMinor: bigint | null;
      maxDiscountMinor: bigint | null;
      maxGlobalRedemptions: number | null;
      maxPerOwnerRedemptions: number | null;
      firstPurchaseOnly: boolean;
      isActive: boolean;
      currentReservedCount: number;
      currentRedeemedCount: number;
    };
    readonly owner: OwnerScopeTarget;
    readonly planCode: string;
    readonly planCategory: SubscriptionCategory;
    readonly billingInterval: BillingInterval;
    readonly pricingMode: PricingMode;
    readonly originalAmountMinor: bigint;
    readonly excludeSubscriptionId?: string;
    readonly now: Date;
  },
): Promise<CouponDiscountCalculation> {
  const { coupon, owner, now } = params;

  if (!coupon.isActive) {
    throw new ConflictError(`Coupon "${coupon.code}" is inactive.`);
  }
  if (now.getTime() < coupon.validFrom.getTime()) {
    throw new ConflictError(`Coupon "${coupon.code}" is not yet valid.`);
  }
  if (coupon.validUntil && now.getTime() >= coupon.validUntil.getTime()) {
    throw new ConflictError(`Coupon "${coupon.code}" has expired.`);
  }
  if (
    coupon.restrictedCategory !== null &&
    coupon.restrictedCategory !== params.planCategory
  ) {
    throw new AuthorizationError(
      `Coupon "${coupon.code}" is restricted to "${coupon.restrictedCategory}" subscriptions.`,
    );
  }
  if (
    coupon.eligiblePlanCodes.length > 0 &&
    !coupon.eligiblePlanCodes.includes(params.planCode)
  ) {
    throw new AuthorizationError(
      `Coupon "${coupon.code}" is not eligible for plan "${params.planCode}".`,
    );
  }
  if (
    coupon.eligibleIntervals.length > 0 &&
    !coupon.eligibleIntervals.includes(params.billingInterval)
  ) {
    throw new AuthorizationError(
      `Coupon "${coupon.code}" is not eligible for "${params.billingInterval}" billing.`,
    );
  }
  if (
    coupon.minPurchaseMinor !== null &&
    params.originalAmountMinor < coupon.minPurchaseMinor
  ) {
    throw new ValidationError(
      `Minimum purchase of ${coupon.minPurchaseMinor.toString()} minor BDT units is required for coupon "${coupon.code}".`,
    );
  }

  if (
    coupon.maxGlobalRedemptions !== null &&
    coupon.currentReservedCount + coupon.currentRedeemedCount >=
      coupon.maxGlobalRedemptions
  ) {
    throw new ConflictError(
      `Coupon "${coupon.code}" has reached its global redemption limit.`,
    );
  }

  if (coupon.maxPerOwnerRedemptions !== null) {
    const ownerCount = await tx.couponRedemption.count({
      where:
        owner.ownerType === "USER"
          ? {
              couponId: coupon.id,
              ownerType: "USER",
              ownerUserId: owner.ownerUserId,
              status: { in: ["RESERVED", "REDEEMED"] },
            }
          : {
              couponId: coupon.id,
              ownerType: "ORGANIZATION",
              ownerOrganizationId: owner.ownerOrganizationId,
              status: { in: ["RESERVED", "REDEEMED"] },
            },
    });
    if (ownerCount >= coupon.maxPerOwnerRedemptions) {
      throw new ConflictError(
        `Per-owner redemption limit reached for coupon "${coupon.code}".`,
      );
    }
  }

  if (coupon.firstPurchaseOnly) {
    const priorPaidSub = await tx.subscription.findFirst({
      where: {
        ...(params.excludeSubscriptionId
          ? { id: { not: params.excludeSubscriptionId } }
          : {}),
        ...(owner.ownerType === "USER"
          ? {
              ownerType: "USER",
              ownerUserId: owner.ownerUserId,
              category: owner.category,
            }
          : {
              ownerType: "ORGANIZATION",
              ownerOrganizationId: owner.ownerOrganizationId,
              category: "ENTERPRISE",
            }),
        status: { in: ["ACTIVE", "PAST_DUE", "EXPIRED", "CANCELED"] },
        planPrice: { pricingMode: { not: "FREE" } },
      },
      select: { id: true },
    });
    if (priorPaidSub) {
      throw new ConflictError(
        `Coupon "${coupon.code}" is restricted to first-time paid purchases in this category.`,
      );
    }
  }

  return calculateCouponDiscount({
    discountType: coupon.discountType,
    discountBps: coupon.discountBps,
    discountMinor: coupon.discountMinor,
    maxDiscountMinor: coupon.maxDiscountMinor,
    pricingMode: params.pricingMode,
    originalAmountMinor: params.originalAmountMinor,
  });
}

/**
 * Pure/read-only coupon validation preview. Does NOT reserve capacity,
 * finalize redemption, or activate any subscription.
 */
export async function validateCouponForTarget(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = validateCouponSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid coupon validation request.",
    );
  }

  const data = parsed.data;
  const code = normalizeCouponCode(data.code);
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const owner = await authorizeCouponOwnerTarget({
    actor: params.actor,
    category: data.category,
    ...(data.organizationId ? { organizationId: data.organizationId } : {}),
    requestId: params.requestId,
    prisma,
  });

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const plan = await tx.subscriptionPlan.findUnique({
        where: { code: data.planCode },
      });
      if (!plan || !plan.isActive || plan.category !== owner.category) {
        throw new NotFoundError(
          `Eligible plan "${data.planCode}" for category "${owner.category}" was not found.`,
        );
      }

      const price = await tx.planPrice.findFirst({
        where: {
          planId: plan.id,
          billingInterval: data.billingInterval,
          currency: "BDT",
          isActive: true,
        },
      });
      if (!price || price.pricingMode === "FREE") {
        throw new ValidationError(
          "Coupons apply only to paid or custom-quote plans.",
        );
      }

      const originalAmountMinor =
        price.pricingMode === "CUSTOM_QUOTE"
          ? data.customAgreedAmountMinor !== undefined
            ? BigInt(data.customAgreedAmountMinor)
            : (() => {
                throw new ValidationError(
                  "customAgreedAmountMinor is required to validate coupons for CUSTOM_QUOTE plans.",
                );
              })()
          : (price.unitAmountMinor ?? 0n);

      const coupon = await tx.coupon.findUnique({ where: { code } });
      if (!coupon) {
        throw new NotFoundError(`Coupon "${code}" was not found.`);
      }

      const discount = await checkCouponEligibilityInTx(tx, {
        coupon,
        owner,
        planCode: plan.code,
        planCategory: plan.category,
        billingInterval: data.billingInterval,
        pricingMode: price.pricingMode,
        originalAmountMinor,
        now,
      });

      return {
        valid: true as const,
        couponId: coupon.id,
        code: coupon.code,
        displayName: coupon.displayName,
        planCode: plan.code,
        billingInterval: data.billingInterval,
        pricingMode: price.pricingMode,
        originalAmountMinor: discount.originalAmountMinor.toString(),
        discountAmountMinor: discount.discountAmountMinor.toString(),
        finalAmountMinor: discount.finalAmountMinor.toString(),
        roundingMode: discount.roundingMode,
        subscriptionActivated: false as const,
      };
    },
  );
}

/**
 * Atomically reserves a coupon against an existing pending paid checkout
 * (`INCOMPLETE` subscription or `pendingUpgradePlanPriceId`).
 *
 * Security Invariants:
 * - Acquires a row-level `FOR UPDATE` lock on `coupons` + per-owner advisory lock
 *   inside `Serializable` isolation so concurrent requests NEVER exceed global or
 *   per-owner limits.
 * - Strictly keeps coupon in `RESERVED` state; NEVER finalizes redemption and
 *   NEVER activates a subscription (finalization occurs ONLY on verified settlement).
 */
export async function reserveCouponForCheckout(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = reserveCouponSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid coupon reservation payload.",
    );
  }

  const data = parsed.data;
  const code = normalizeCouponCode(data.code);
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  // First read subscription metadata safely to determine category & verify caller authorization
  const subMeta = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.subscription.findUnique({
        where: { id: data.subscriptionId },
        select: {
          id: true,
          ownerType: true,
          ownerUserId: true,
          ownerOrganizationId: true,
          tenantId: true,
          category: true,
        },
      }),
  );

  if (!subMeta) {
    throw new NotFoundError("Subscription checkout record was not found.");
  }

  const owner = await authorizeCouponOwnerTarget({
    actor: params.actor,
    category: subMeta.category,
    ...(subMeta.ownerOrganizationId
      ? { organizationId: subMeta.ownerOrganizationId }
      : {}),
    requestId: params.requestId,
    prisma,
  });

  if (
    (owner.ownerType === "USER" &&
      (subMeta.ownerType !== "USER" ||
        subMeta.ownerUserId !== owner.ownerUserId)) ||
    (owner.ownerType === "ORGANIZATION" &&
      (subMeta.ownerType !== "ORGANIZATION" ||
        subMeta.ownerOrganizationId !== owner.ownerOrganizationId))
  ) {
    throw new AuthorizationError(
      "You are not authorized to apply a coupon to this subscription.",
    );
  }

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const sub = await tx.subscription.findUnique({
          where: { id: data.subscriptionId },
          include: {
            plan: true,
            planPrice: true,
            pendingUpgradePlanPrice: { include: { plan: true } },
          },
        });
        if (!sub) {
          throw new NotFoundError("Subscription checkout record was not found.");
        }

        const isPendingUpgrade =
          sub.pendingUpgradePlanPrice !== null &&
          (sub.status === "ACTIVE" || sub.status === "TRIALING");
        const isIncompleteCheckout = sub.status === "INCOMPLETE";

        if (!isPendingUpgrade && !isIncompleteCheckout) {
          throw new ConflictError(
            "Coupons can only be reserved for INCOMPLETE checkouts or pending upgrades awaiting payment.",
          );
        }

        const effectivePrice =
          isPendingUpgrade && sub.pendingUpgradePlanPrice
            ? sub.pendingUpgradePlanPrice
            : sub.planPrice;
        const effectivePlan =
          isPendingUpgrade && sub.pendingUpgradePlanPrice
            ? sub.pendingUpgradePlanPrice.plan
            : sub.plan;

        if (effectivePrice.pricingMode === "FREE") {
          throw new ValidationError("Coupons cannot be applied to FREE plans.");
        }

        const originalAmountMinor =
          effectivePrice.pricingMode === "CUSTOM_QUOTE"
            ? (sub.customAgreedAmountMinor ?? 0n)
            : (effectivePrice.unitAmountMinor ?? 0n);

        if (originalAmountMinor <= 0n) {
          throw new ValidationError(
            "Eligible checkout charge must be strictly positive.",
          );
        }

        // Lock coupon row FOR UPDATE to serialize global capacity updates
        const lockedCoupons = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text
          FROM public.coupons
          WHERE code = ${code}
          FOR UPDATE
        `;
        if (!lockedCoupons[0]) {
          throw new NotFoundError(`Coupon "${code}" was not found.`);
        }

        const coupon = await tx.coupon.findUniqueOrThrow({
          where: { id: lockedCoupons[0].id },
        });

        // Per-(coupon, owner) transaction advisory lock prevents concurrent per-owner over-redemption
        const ownerId =
          owner.ownerType === "USER"
            ? owner.ownerUserId!
            : owner.ownerOrganizationId!;
        const advisoryKey = `${coupon.id}:${ownerId}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${advisoryKey}))`;

        if (data.idempotencyKey) {
          const existingIdem = await tx.couponRedemption.findFirst({
            where:
              owner.ownerType === "USER"
                ? {
                    ownerType: "USER",
                    ownerUserId: owner.ownerUserId,
                    couponId: coupon.id,
                    idempotencyKey: data.idempotencyKey,
                  }
                : {
                    ownerType: "ORGANIZATION",
                    ownerOrganizationId: owner.ownerOrganizationId,
                    couponId: coupon.id,
                    idempotencyKey: data.idempotencyKey,
                  },
          });
          if (existingIdem) {
            return {
              redemptionId: existingIdem.id,
              couponId: existingIdem.couponId,
              code: coupon.code,
              status: existingIdem.status,
              originalAmountMinor: existingIdem.originalAmountMinor.toString(),
              discountAmountMinor: existingIdem.discountAmountMinor.toString(),
              finalAmountMinor: existingIdem.finalAmountMinor.toString(),
              idempotentReplay: true,
              subscriptionStatusUnchanged: sub.status,
            };
          }
        }

        const discount = await checkCouponEligibilityInTx(tx, {
          coupon,
          owner,
          planCode: effectivePlan.code,
          planCategory: effectivePlan.category,
          billingInterval: effectivePrice.billingInterval,
          pricingMode: effectivePrice.pricingMode,
          originalAmountMinor,
          excludeSubscriptionId: sub.id,
          now,
        });

        await tx.coupon.update({
          where: { id: coupon.id },
          data: {
            currentReservedCount: { increment: 1 },
          },
        });

        const redemption = await tx.couponRedemption.create({
          data: {
            couponId: coupon.id,
            subscriptionId: sub.id,
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            planCode: effectivePlan.code,
            billingInterval: effectivePrice.billingInterval,
            pricingMode: effectivePrice.pricingMode,
            originalAmountMinor: discount.originalAmountMinor,
            discountAmountMinor: discount.discountAmountMinor,
            finalAmountMinor: discount.finalAmountMinor,
            status: "RESERVED",
            reservationExpiresAt: new Date(now.getTime() + 60 * 60 * 1000),
          idempotencyKey: data.idempotencyKey ?? null,
          actorUserId: params.actor.userId,
          requestId: params.requestId,
        },
      });

      return {
        redemptionId: redemption.id,
        couponId: redemption.couponId,
        code: coupon.code,
        status: redemption.status,
        originalAmountMinor: redemption.originalAmountMinor.toString(),
        discountAmountMinor: redemption.discountAmountMinor.toString(),
        finalAmountMinor: redemption.finalAmountMinor.toString(),
        idempotentReplay: false,
        subscriptionStatusUnchanged: sub.status,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError(
        "Concurrent coupon reservation conflict or limit reached; please retry.",
      );
    }
    throw error;
  }
}

export async function releaseCouponReservation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = releaseCouponSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid coupon release request.",
    );
  }

  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  const meta = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.couponRedemption.findUnique({
        where: { id: parsed.data.redemptionId },
      }),
  );
  if (!meta) {
    throw new NotFoundError("Coupon reservation was not found.");
  }

  const owner = await authorizeCouponOwnerTarget({
    actor: params.actor,
    category: meta.category,
    ...(meta.ownerOrganizationId
      ? { organizationId: meta.ownerOrganizationId }
      : {}),
    requestId: params.requestId,
    prisma,
  });

  if (
    (owner.ownerType === "USER" && meta.ownerUserId !== owner.ownerUserId) ||
    (owner.ownerType === "ORGANIZATION" &&
      meta.ownerOrganizationId !== owner.ownerOrganizationId)
  ) {
    throw new AuthorizationError(
      "You are not authorized to release this coupon reservation.",
    );
  }

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.couponRedemption.findUnique({
        where: { id: parsed.data.redemptionId },
      });
      if (!existing) {
        throw new NotFoundError("Coupon reservation was not found.");
      }
      if (existing.status === "REDEEMED") {
        throw new ConflictError(
          "Finalized coupon redemptions cannot be released.",
        );
      }
      if (existing.status === "RELEASED" || existing.status === "EXPIRED") {
        return existing;
      }

      await tx.$queryRaw`
        SELECT id FROM public.coupons WHERE id = ${existing.couponId}::uuid FOR UPDATE
      `;

      const updated = await tx.couponRedemption.update({
        where: { id: existing.id },
        data: {
          status: "RELEASED",
          releasedAt: now,
          releaseReason: parsed.data.reason,
        },
      });

      await tx.coupon.update({
        where: { id: existing.couponId },
        data: {
          currentReservedCount: { decrement: 1 },
        },
      });

      return updated;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/**
 * Internal settlement finalizer invoked strictly within verified payment
 * confirmation transactions (`confirmPaidSubscriptionActivation` / STEP 06D ledger).
 */
export async function finalizeReservedCouponsForSubscriptionInTx(
  tx: TenantTransactionClient,
  params: {
    readonly subscriptionId: string;
    readonly now: Date;
  },
): Promise<number> {
  const reserved = await tx.couponRedemption.findMany({
    where: {
      subscriptionId: params.subscriptionId,
      status: "RESERVED",
    },
  });

  for (const item of reserved) {
    await tx.$queryRaw`
      SELECT id FROM public.coupons WHERE id = ${item.couponId}::uuid FOR UPDATE
    `;

    await tx.couponRedemption.update({
      where: { id: item.id },
      data: {
        status: "REDEEMED",
        redeemedAt: params.now,
      },
    });

    await tx.coupon.update({
      where: { id: item.couponId },
      data: {
        currentReservedCount: { decrement: 1 },
        currentRedeemedCount: { increment: 1 },
      },
    });
  }

  return reserved.length;
}

/**
 * Privileged manual/finance coupon redemption finalizer for an ALREADY ACTIVE
 * subscription settlement boundary. Requires MFA + recent auth.
 */
export async function finalizeCouponRedemption(params: {
  readonly actor: VerifiedAuthActor;
  readonly redemptionId: string;
  readonly now?: Date;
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

  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.couponRedemption.findUnique({
        where: { id: params.redemptionId },
        include: { subscription: true },
      });
      if (!existing) {
        throw new NotFoundError("Coupon redemption record was not found.");
      }
      if (existing.status === "REDEEMED") {
        return existing;
      }
      if (existing.status !== "RESERVED") {
        throw new ConflictError(
          `Cannot finalize coupon in status "${existing.status}".`,
        );
      }
      if (
        existing.subscription.status !== "ACTIVE" ||
        existing.subscription.pendingUpgradePlanPriceId !== null
      ) {
        throw new ConflictError(
          "Paid coupon redemption can only be finalized after verified subscription payment activation.",
        );
      }

      await tx.$queryRaw`
        SELECT id FROM public.coupons WHERE id = ${existing.couponId}::uuid FOR UPDATE
      `;

      const finalized = await tx.couponRedemption.update({
        where: { id: existing.id },
        data: {
          status: "REDEEMED",
          redeemedAt: now,
        },
      });

      await tx.coupon.update({
        where: { id: existing.couponId },
        data: {
          currentReservedCount: { decrement: 1 },
          currentRedeemedCount: { increment: 1 },
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "SUBSCRIPTION",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: existing.tenantId,
        targetType: "coupon_redemption",
        targetId: finalized.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: "COUPON_REDEMPTION_FINALIZED",
          subscriptionId: existing.subscriptionId,
          discountAmountMinor: existing.discountAmountMinor.toString(),
          finalAmountMinor: existing.finalAmountMinor.toString(),
        },
      });

      return finalized;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

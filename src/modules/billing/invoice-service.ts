import "server-only";
import crypto from "node:crypto";
import {
  Prisma,
  type InvoiceLineItemType,
  type PaymentEnvironmentMode,
  type PrismaClient,
  type SubscriptionCategory,
} from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import {
  calculateUpgradeProrationPreview,
  computeBillingPeriodEndUtc,
} from "@/modules/subscriptions";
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
} from "@/platform/errors";
import { bdtFromPaisa, formatBdt } from "@/platform/money";
import { deriveInvoiceRefundState } from "./domain/accounting";
import type { BillingOwnerScope } from "./ledger-service";

export const DEFAULT_INVOICE_DUE_DAYS = 7;

export interface ComputedInvoiceLine {
  readonly itemType: InvoiceLineItemType;
  readonly description: string;
  readonly quantity: number;
  readonly unitAmountMinor: bigint;
  readonly netAmountMinor: bigint;
  readonly planPriceId: string | null;
  readonly couponRedemptionId: string | null;
  readonly periodStart: Date | null;
  readonly periodEnd: Date | null;
}

export interface ServerInvoiceCalculation {
  readonly lines: readonly ComputedInvoiceLine[];
  readonly subtotalMinor: bigint;
  readonly discountTotalMinor: bigint;
  readonly prorationNetMinor: bigint;
  readonly totalPayableMinor: bigint;
}

/**
 * Pure server-side subscription invoice calculator.
 * Never trusts client-supplied amounts, discounts, or payable totals.
 */
export function computeSubscriptionInvoiceBreakdown(params: {
  readonly planDisplayName: string;
  readonly planCode: string;
  readonly planPriceId: string;
  readonly pricingMode: "FREE" | "FIXED" | "CUSTOM_QUOTE";
  readonly unitAmountMinor: bigint | null;
  readonly customAgreedAmountMinor: bigint | null;
  readonly customAgreementRef: string | null;
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly upgradeProration?: {
    readonly unusedCreditMinor: bigint;
    readonly targetRemainingChargeMinor: bigint;
    readonly currentPlanDisplayName: string;
  } | null;
  readonly couponDiscount?: {
    readonly redemptionId: string;
    readonly couponCode: string;
    readonly discountAmountMinor: bigint;
  } | null;
}): ServerInvoiceCalculation {
  const lines: ComputedInvoiceLine[] = [];
  let preDiscountTotalMinor = 0n;
  let prorationNetMinor = 0n;

  if (params.pricingMode === "CUSTOM_QUOTE") {
    if (
      !params.customAgreementRef ||
      params.customAgreedAmountMinor === null ||
      params.customAgreedAmountMinor <= 0n
    ) {
      throw new ValidationError(
        "Custom enterprise quotations require an authorized price agreement and strictly positive agreed amount.",
      );
    }
  }

  const basePeriodMinor =
    params.pricingMode === "CUSTOM_QUOTE"
      ? (params.customAgreedAmountMinor ?? 0n)
      : (params.unitAmountMinor ?? 0n);

  if (params.pricingMode === "FIXED" && basePeriodMinor <= 0n) {
    throw new ValidationError("Fixed paid plan price must be strictly positive.");
  }

  if (params.upgradeProration) {
    const charge = params.upgradeProration.targetRemainingChargeMinor;
    const credit = params.upgradeProration.unusedCreditMinor;
    if (charge < 0n || credit < 0n) {
      throw new ValidationError("Proration values cannot be negative.");
    }

    lines.push({
      itemType: "PRORATION_CHARGE",
      description: `Prorated remaining period charge — ${params.planDisplayName}`,
      quantity: 1,
      unitAmountMinor: charge,
      netAmountMinor: charge,
      planPriceId: params.planPriceId,
      couponRedemptionId: null,
      periodStart: params.periodStart,
      periodEnd: params.periodEnd,
    });

    if (credit > 0n) {
      lines.push({
        itemType: "PRORATION_CREDIT",
        description: `Unused period credit — ${params.upgradeProration.currentPlanDisplayName}`,
        quantity: 1,
        unitAmountMinor: credit,
        netAmountMinor: -credit,
        planPriceId: null,
        couponRedemptionId: null,
        periodStart: params.periodStart,
        periodEnd: params.periodEnd,
      });
    }

    prorationNetMinor = charge > credit ? charge - credit : 0n;
    preDiscountTotalMinor = prorationNetMinor;
  } else {
    lines.push({
      itemType: "SUBSCRIPTION_CHARGE",
      description: `${params.planDisplayName} (${params.planCode}) subscription period`,
      quantity: 1,
      unitAmountMinor: basePeriodMinor,
      netAmountMinor: basePeriodMinor,
      planPriceId: params.planPriceId,
      couponRedemptionId: null,
      periodStart: params.periodStart,
      periodEnd: params.periodEnd,
    });
    preDiscountTotalMinor = basePeriodMinor;
  }

  let discountTotalMinor = 0n;
  if (params.couponDiscount && params.couponDiscount.discountAmountMinor > 0n) {
    discountTotalMinor =
      params.couponDiscount.discountAmountMinor > preDiscountTotalMinor
        ? preDiscountTotalMinor
        : params.couponDiscount.discountAmountMinor;

    if (params.pricingMode === "CUSTOM_QUOTE" && preDiscountTotalMinor - discountTotalMinor <= 0n) {
      throw new ValidationError(
        "Custom enterprise quotation invoices cannot be reduced to zero by coupons.",
      );
    }

    if (discountTotalMinor > 0n) {
      lines.push({
        itemType: "COUPON_DISCOUNT",
        description: `Promotional coupon (${params.couponDiscount.couponCode})`,
        quantity: 1,
        unitAmountMinor: discountTotalMinor,
        netAmountMinor: -discountTotalMinor,
        planPriceId: null,
        couponRedemptionId: params.couponDiscount.redemptionId,
        periodStart: params.periodStart,
        periodEnd: params.periodEnd,
      });
    }
  }

  const totalPayableMinor =
    preDiscountTotalMinor > discountTotalMinor
      ? preDiscountTotalMinor - discountTotalMinor
      : 0n;

  return Object.freeze({
    lines: Object.freeze(lines),
    subtotalMinor: preDiscountTotalMinor,
    discountTotalMinor,
    prorationNetMinor,
    totalPayableMinor,
  });
}

function generateInvoiceNumber(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `MS-INV-${y}${m}${d}-${suffix}`;
}

function generateAdjustmentNumber(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `MS-CRN-${y}${m}-${suffix}`;
}

export async function authorizeBillingOwnerForCategory(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string | undefined;
  readonly accessMode: "READ" | "MANAGE";
  readonly requestId: string;
  readonly prisma: PrismaClient;
}): Promise<BillingOwnerScope> {
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  if (params.category === "PATIENT" || params.category === "DOCTOR") {
    return {
      ownerType: "USER",
      ownerUserId: params.actor.userId,
      ownerOrganizationId: null,
      tenantId: null,
    };
  }

  const perm =
    params.accessMode === "READ"
      ? ORGANIZATION_PERMISSIONS.ORG_BILLING_READ
      : ORGANIZATION_PERMISSIONS.ORG_BILLING_MANAGE;

  return withVerifiedOrganizationTransaction(
    params.actor,
    perm,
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
    }),
  );
}

const upsertBillingCustomerSchema = z.object({
  category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
  organizationId: z.string().uuid().optional(),
  legalName: z.string().trim().min(2).max(200),
  billingEmail: z.string().trim().email().max(320),
  billingPhone: z.string().trim().min(5).max(40).optional(),
  billingAddress: z.string().trim().min(3).max(400).optional(),
  taxPlaceholderNote: z.string().trim().max(240).optional(),
});

export async function upsertBillingCustomer(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = upsertBillingCustomerSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid billing customer profile.",
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category: data.category,
    organizationId: data.organizationId,
    accessMode: "MANAGE",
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
      if (owner.ownerType === "USER") {
        return tx.billingCustomer.upsert({
          where: { ownerUserId: owner.ownerUserId! },
          update: {
            legalName: data.legalName,
            billingEmail: data.billingEmail.toLowerCase(),
            billingPhone: data.billingPhone ?? null,
            billingAddress: data.billingAddress ?? null,
            taxPlaceholderNote: data.taxPlaceholderNote ?? null,
          },
          create: {
            ownerType: "USER",
            ownerUserId: owner.ownerUserId,
            legalName: data.legalName,
            billingEmail: data.billingEmail.toLowerCase(),
            billingPhone: data.billingPhone ?? null,
            billingAddress: data.billingAddress ?? null,
            countryCode: "BD",
            currency: "BDT",
            taxPlaceholderNote: data.taxPlaceholderNote ?? null,
            createdByUserId: params.actor.userId,
          },
        });
      }

      return tx.billingCustomer.upsert({
        where: { ownerOrganizationId: owner.ownerOrganizationId! },
        update: {
          legalName: data.legalName,
          billingEmail: data.billingEmail.toLowerCase(),
          billingPhone: data.billingPhone ?? null,
          billingAddress: data.billingAddress ?? null,
          taxPlaceholderNote: data.taxPlaceholderNote ?? null,
        },
        create: {
          ownerType: "ORGANIZATION",
          ownerOrganizationId: owner.ownerOrganizationId,
          tenantId: owner.tenantId,
          legalName: data.legalName,
          billingEmail: data.billingEmail.toLowerCase(),
          billingPhone: data.billingPhone ?? null,
          billingAddress: data.billingAddress ?? null,
          countryCode: "BD",
          currency: "BDT",
          taxPlaceholderNote: data.taxPlaceholderNote ?? null,
          createdByUserId: params.actor.userId,
        },
      });
    },
  );
}

export async function ensureBillingCustomerInTx(
  tx: TenantTransactionClient,
  params: {
    readonly owner: BillingOwnerScope;
    readonly fallbackActor: VerifiedAuthActor;
  },
) {
  if (params.owner.ownerType === "USER") {
    const existing = await tx.billingCustomer.findUnique({
      where: { ownerUserId: params.owner.ownerUserId! },
    });
    if (existing) return existing;

    const user = await tx.user.findUniqueOrThrow({
      where: { id: params.owner.ownerUserId! },
      select: { name: true, email: true },
    });
    return tx.billingCustomer.create({
      data: {
        ownerType: "USER",
        ownerUserId: params.owner.ownerUserId,
        legalName: user.name,
        billingEmail: user.email,
        countryCode: "BD",
        currency: "BDT",
        createdByUserId: params.fallbackActor.userId,
      },
    });
  }

  const existingOrg = await tx.billingCustomer.findUnique({
    where: { ownerOrganizationId: params.owner.ownerOrganizationId! },
  });
  if (existingOrg) return existingOrg;

  const org = await tx.organization.findUniqueOrThrow({
    where: { id: params.owner.ownerOrganizationId! },
    select: { name: true, contactEmail: true, address: true },
  });
  return tx.billingCustomer.create({
    data: {
      ownerType: "ORGANIZATION",
      ownerOrganizationId: params.owner.ownerOrganizationId,
      tenantId: params.owner.tenantId,
      legalName: org.name,
      billingEmail: org.contactEmail ?? params.fallbackActor.email,
      billingAddress: org.address ?? null,
      countryCode: "BD",
      currency: "BDT",
      createdByUserId: params.fallbackActor.userId,
    },
  });
}

/**
 * Generates and issues (`DRAFT -> OPEN`) an immutable invoice directly from the
 * server's persisted `Subscription`, versioned `PlanPrice`, upgrade proration, and
 * active `RESERVED` coupon. Ignores any client pricing input.
 */
export async function issueSubscriptionInvoice(params: {
  readonly actor: VerifiedAuthActor;
  readonly subscriptionId: string;
  readonly environmentMode?: PaymentEnvironmentMode;
  readonly dueDays?: number;
  readonly notes?: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  const envMode: PaymentEnvironmentMode = params.environmentMode ?? "SANDBOX";
  if (envMode === "LIVE") {
    throw new ConflictError(
      "LIVE invoices cannot be issued while LIVE_PAYMENTS_ENABLED is disabled.",
    );
  }
  const now = params.now ?? new Date();
  const dueDays = params.dueDays ?? DEFAULT_INVOICE_DUE_DAYS;

  // Authorize caller strictly against subscription ownership
  const subHead = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.subscription.findUnique({
        where: { id: params.subscriptionId },
        select: {
          id: true,
          category: true,
          ownerType: true,
          ownerUserId: true,
          ownerOrganizationId: true,
        },
      }),
  );
  if (!subHead) {
    throw new NotFoundError("Subscription was not found.");
  }

  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category: subHead.category,
    ...(subHead.ownerOrganizationId
      ? { organizationId: subHead.ownerOrganizationId }
      : {}),
    accessMode: "MANAGE",
    requestId: params.requestId,
    prisma,
  });

  if (
    (owner.ownerType === "USER" &&
      (subHead.ownerType !== "USER" ||
        subHead.ownerUserId !== owner.ownerUserId)) ||
    (owner.ownerType === "ORGANIZATION" &&
      (subHead.ownerType !== "ORGANIZATION" ||
        subHead.ownerOrganizationId !== owner.ownerOrganizationId))
  ) {
    throw new AuthorizationError(
      "You are not authorized to issue invoices for this subscription.",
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
          where: { id: params.subscriptionId },
          include: {
            plan: true,
            planPrice: true,
            pendingUpgradePlanPrice: { include: { plan: true } },
            couponRedemptions: {
              where: { status: "RESERVED" },
              include: { coupon: true },
              take: 1,
            },
          },
        });
        if (!sub) {
          throw new NotFoundError("Subscription was not found.");
        }

        const isPendingUpgrade =
          sub.pendingUpgradePlanPrice !== null &&
          (sub.status === "ACTIVE" || sub.status === "TRIALING");
        const isInitialPaidCheckout = sub.status === "INCOMPLETE";
        const isRenewalDue = sub.status === "PAST_DUE";

        if (!isPendingUpgrade && !isInitialPaidCheckout && !isRenewalDue) {
          throw new ConflictError(
            "An invoice can only be issued for an INCOMPLETE checkout, PAST_DUE renewal, or active pending upgrade.",
          );
        }

        const targetPrice = isPendingUpgrade
          ? sub.pendingUpgradePlanPrice!
          : sub.planPrice;
        const targetPlan = isPendingUpgrade
          ? sub.pendingUpgradePlanPrice!.plan
          : sub.plan;

        if (targetPrice.pricingMode === "FREE") {
          throw new ValidationError(
            "Zero-cost FREE tiers do not require payable invoices.",
          );
        }

        // Return existing OPEN invoice matching exact target price if already issued cleanly
        const existingOpen = await tx.invoice.findFirst({
          where: {
            subscriptionId: sub.id,
            planPriceId: targetPrice.id,
            status: "OPEN",
            environmentMode: envMode,
          },
          include: {
            lineItems: { orderBy: { lineNumber: "asc" } },
            adjustments: true,
          },
        });
        if (existingOpen) {
          return existingOpen;
        }

        const billingCustomer = await ensureBillingCustomerInTx(tx, {
          owner,
          fallbackActor: params.actor,
        });

        const periodStart = isPendingUpgrade ? now : sub.currentPeriodStart;
        const periodEnd = isPendingUpgrade
          ? computeBillingPeriodEndUtc(
              now,
              targetPrice.billingInterval,
              sub.billingAnchorDay,
            )
          : sub.currentPeriodEnd;

        let upgradeProration: {
          unusedCreditMinor: bigint;
          targetRemainingChargeMinor: bigint;
          currentPlanDisplayName: string;
        } | null = null;

        if (isPendingUpgrade) {
          const targetPeriodMinor =
            targetPrice.pricingMode === "CUSTOM_QUOTE"
              ? (sub.customAgreedAmountMinor ?? 0n)
              : (targetPrice.unitAmountMinor ?? 0n);

          if (sub.status === "ACTIVE") {
            const currentMinor =
              sub.customAgreedAmountMinor ?? sub.planPrice.unitAmountMinor ?? 0n;
            const proration = calculateUpgradeProrationPreview({
              currentPeriodStart: sub.currentPeriodStart,
              currentPeriodEnd: sub.currentPeriodEnd,
              effectiveAt: now,
              currentPeriodAmountMinor: currentMinor,
              targetPeriodAmountMinor: targetPeriodMinor,
            });
            upgradeProration = {
              unusedCreditMinor: BigInt(proration.unusedCreditMinor),
              targetRemainingChargeMinor: BigInt(
                proration.targetRemainingChargeMinor,
              ),
              currentPlanDisplayName: sub.plan.displayName,
            };
          } else {
            // Trialing -> paid upgrade charges full period price
            upgradeProration = {
              unusedCreditMinor: 0n,
              targetRemainingChargeMinor: targetPeriodMinor,
              currentPlanDisplayName: sub.plan.displayName,
            };
          }
        }

        const reservedCoupon = sub.couponRedemptions[0] ?? null;
        const breakdown = computeSubscriptionInvoiceBreakdown({
          planDisplayName: targetPlan.displayName,
          planCode: targetPlan.code,
          planPriceId: targetPrice.id,
          pricingMode: targetPrice.pricingMode,
          unitAmountMinor: targetPrice.unitAmountMinor,
          customAgreedAmountMinor: sub.customAgreedAmountMinor,
          customAgreementRef: sub.customAgreementRef,
          periodStart,
          periodEnd,
          upgradeProration,
          couponDiscount: reservedCoupon
            ? {
                redemptionId: reservedCoupon.id,
                couponCode: reservedCoupon.coupon.code,
                discountAmountMinor: reservedCoupon.discountAmountMinor,
              }
            : null,
        });

        const draft = await tx.invoice.create({
          data: {
            invoiceNumber: generateInvoiceNumber(now),
            billingCustomerId: billingCustomer.id,
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            subscriptionId: sub.id,
            planPriceId: targetPrice.id,
            stream: "PLATFORM_SUBSCRIPTION",
            status: "DRAFT",
            environmentMode: envMode,
            isSimulated: true,
            currency: "BDT",
            subtotalMinor: breakdown.subtotalMinor,
            discountTotalMinor: breakdown.discountTotalMinor,
            prorationNetMinor: breakdown.prorationNetMinor,
            creditAdjustmentMinor: 0n,
            totalPayableMinor: breakdown.totalPayableMinor,
            amountPaidMinor: 0n,
            amountRefundedMinor: 0n,
            periodStart,
            periodEnd,
            snapshotCustomerName: billingCustomer.legalName,
            snapshotCustomerEmail: billingCustomer.billingEmail,
            snapshotPlanCode: targetPlan.code,
            snapshotPlanDisplayName: targetPlan.displayName,
            snapshotUnitAmountMinor:
              targetPrice.pricingMode === "CUSTOM_QUOTE"
                ? sub.customAgreedAmountMinor
                : targetPrice.unitAmountMinor,
            customAgreementRef: sub.customAgreementRef,
            notes: params.notes ?? null,
            createdByUserId: params.actor.userId,
          },
        });

        for (let idx = 0; idx < breakdown.lines.length; idx++) {
          const line = breakdown.lines[idx]!;
          await tx.invoiceLineItem.create({
            data: {
              invoiceId: draft.id,
              lineNumber: idx + 1,
              itemType: line.itemType,
              description: line.description,
              quantity: line.quantity,
              unitAmountMinor: line.unitAmountMinor,
              netAmountMinor: line.netAmountMinor,
              currency: "BDT",
              planPriceId: line.planPriceId,
              couponRedemptionId: line.couponRedemptionId,
              periodStart: line.periodStart,
              periodEnd: line.periodEnd,
            },
          });
        }

        const dueAt = new Date(now.getTime() + dueDays * 24 * 60 * 60 * 1000);
        const issued = await tx.invoice.update({
          where: { id: draft.id },
          data: {
            status: "OPEN",
            issuedAt: now,
            dueAt,
          },
          include: {
            lineItems: { orderBy: { lineNumber: "asc" } },
            adjustments: true,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "BILLING_LEDGER",
          severity: "INFO",
          userId: params.actor.userId,
          tenantId: owner.tenantId,
          targetType: "invoice",
          targetId: issued.id,
          actorScope: "SYSTEM",
          requestId: params.requestId,
          metadata: {
            operation: "INVOICE_ISSUED",
            invoiceNumber: issued.invoiceNumber,
            totalPayableMinor: issued.totalPayableMinor.toString(),
            environmentMode: issued.environmentMode,
            isSimulated: issued.isSimulated,
          },
        });

        return issued;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError("Concurrent invoice creation conflict; please retry.");
    }
    throw error;
  }
}

export async function applyInvoiceCreditAdjustment(params: {
  readonly actor: VerifiedAuthActor;
  readonly invoiceId: string;
  readonly amountMinor: bigint;
  readonly reason: string;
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

  if (params.amountMinor <= 0n) {
    throw new ValidationError("Credit adjustment amount must be positive.");
  }
  if (!params.reason || params.reason.trim().length < 3) {
    throw new ValidationError("Credit adjustment reason is required.");
  }
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id: params.invoiceId } });
      if (!inv) {
        throw new NotFoundError("Invoice was not found.");
      }
      if (inv.status !== "OPEN") {
        throw new ConflictError(
          `Credit adjustments can only be added to OPEN invoices (current: ${inv.status}).`,
        );
      }

      const nextCreditTotal = inv.creditAdjustmentMinor + params.amountMinor;
      if (nextCreditTotal > inv.totalPayableMinor) {
        throw new ConflictError(
          "Cumulative credit adjustments cannot exceed invoice totalPayableMinor.",
        );
      }

      const adj = await tx.invoiceAdjustment.create({
        data: {
          invoiceId: inv.id,
          adjustmentNumber: generateAdjustmentNumber(now),
          ownerType: inv.ownerType,
          ownerUserId: inv.ownerUserId,
          ownerOrganizationId: inv.ownerOrganizationId,
          tenantId: inv.tenantId,
          environmentMode: inv.environmentMode,
          isSimulated: inv.isSimulated,
          currency: "BDT",
          amountMinor: params.amountMinor,
          reason: params.reason.trim(),
          createdByUserId: params.actor.userId,
        },
      });

      await tx.invoice.update({
        where: { id: inv.id },
        data: { creditAdjustmentMinor: nextCreditTotal },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "BILLING_LEDGER",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: inv.tenantId,
        targetType: "invoice_adjustment",
        targetId: adj.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: "INVOICE_CREDIT_NOTE_ADDED",
          invoiceNumber: inv.invoiceNumber,
          adjustmentNumber: adj.adjustmentNumber,
          amountMinor: params.amountMinor.toString(),
        },
      });

      return adj;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function markInvoiceVoidOrUncollectible(params: {
  readonly actor: VerifiedAuthActor;
  readonly invoiceId: string;
  readonly targetStatus: "VOID" | "UNCOLLECTIBLE";
  readonly reason: string;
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
      const inv = await tx.invoice.findUnique({ where: { id: params.invoiceId } });
      if (!inv) {
        throw new NotFoundError("Invoice was not found.");
      }
      if (inv.status !== "OPEN" && inv.status !== "DRAFT") {
        throw new ConflictError(
          `Cannot mark invoice in status "${inv.status}" as ${params.targetStatus}.`,
        );
      }

      const updated = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          status: params.targetStatus,
          ...(params.targetStatus === "VOID" ? { voidedAt: now } : {}),
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "BILLING_LEDGER",
        severity: "WARNING",
        userId: params.actor.userId,
        tenantId: inv.tenantId,
        targetType: "invoice",
        targetId: inv.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: `INVOICE_MARKED_${params.targetStatus}`,
          invoiceNumber: inv.invoiceNumber,
          reason: params.reason,
        },
      });

      return updated;
    },
  );
}

export async function listInvoicesForOwner(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category: params.category,
    organizationId: params.organizationId,
    accessMode: "READ",
    requestId: params.requestId,
    prisma,
  });

  const rows =
    owner.ownerType === "USER"
      ? await withUserAccountTransaction(
          prisma,
          {
            actorUserId: params.actor.userId,
            actorScope: params.category === "DOCTOR" ? "DOCTOR" : "PATIENT",
            requestId: params.requestId,
          },
          async (tx) =>
            tx.invoice.findMany({
              where: { ownerType: "USER", ownerUserId: owner.ownerUserId },
              include: {
                lineItems: { orderBy: { lineNumber: "asc" } },
                adjustments: true,
              },
              orderBy: { createdAt: "desc" },
              take: 50,
            }),
        )
      : await withVerifiedOrganizationTransaction(
          params.actor,
          ORGANIZATION_PERMISSIONS.ORG_BILLING_READ,
          {
            organizationId: owner.ownerOrganizationId!,
            requestId: params.requestId,
            prisma,
          },
          async (tx) =>
            tx.invoice.findMany({
              where: {
                ownerType: "ORGANIZATION",
                ownerOrganizationId: owner.ownerOrganizationId,
              },
              include: {
                lineItems: { orderBy: { lineNumber: "asc" } },
                adjustments: true,
              },
              orderBy: { createdAt: "desc" },
              take: 50,
            }),
        );

  return rows.map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    status: inv.status,
    refundState: deriveInvoiceRefundState(
      inv.amountPaidMinor,
      inv.amountRefundedMinor,
    ),
    environmentMode: inv.environmentMode,
    isSimulated: inv.isSimulated,
    currency: inv.currency,
    subtotalMinor: inv.subtotalMinor.toString(),
    discountTotalMinor: inv.discountTotalMinor.toString(),
    creditAdjustmentMinor: inv.creditAdjustmentMinor.toString(),
    totalPayableMinor: inv.totalPayableMinor.toString(),
    amountPaidMinor: inv.amountPaidMinor.toString(),
    amountRefundedMinor: inv.amountRefundedMinor.toString(),
    formattedTotal: formatBdt(bdtFromPaisa(inv.totalPayableMinor)),
    snapshotPlanCode: inv.snapshotPlanCode,
    issuedAtIso: inv.issuedAt?.toISOString() ?? null,
    paidAtIso: inv.paidAt?.toISOString() ?? null,
    lineItemsCount: inv.lineItems.length,
    adjustmentsCount: inv.adjustments.length,
  }));
}

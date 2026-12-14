import "server-only";
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  authorizeBillingOwnerForCategory,
  computeSubscriptionInvoiceBreakdown,
  ensureBillingCustomerInTx,
  listInvoicesForOwner,
} from "./invoice-service";
import { getSeparatedFinancialRevenueReport } from "./ledger-service";
import { listPaymentTransactionsForOwner } from "./payment-service";
import {
  calculateUpgradeProrationPreview,
  getEffectiveSubscriptionForOwner,
  getUsageSummaryForOwner,
  resolveEffectiveEntitlements,
  validateCouponForTarget,
  type SubscriptionCategory,
} from "@/modules/subscriptions";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import {
  PLATFORM_PERMISSIONS,
  hasPlatformPermission,
} from "@/platform/authz";
import {
  requirePlatformPermission,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from "@/platform/errors";
import { bdtFromPaisa, formatBdt } from "@/platform/money";

const prorationPreviewSchema = z
  .object({
    category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
    organizationId: z.string().uuid().optional(),
    targetPlanCode: z.string().trim().min(2).max(64),
    targetBillingInterval: z.enum(["MONTHLY", "ANNUAL"]),
    couponCode: z.string().trim().min(2).max(64).optional(),
  })
  .strict();

const enterpriseQuoteSchema = z
  .object({
    organizationId: z.string().uuid().optional(),
    organizationName: z.string().trim().min(2).max(160),
    contactName: z.string().trim().min(2).max(120),
    contactEmail: z.string().trim().email().max(180),
    contactPhone: z.string().trim().min(6).max(40).optional(),
    estimatedStaffSeats: z.coerce.number().int().min(1).max(100_000),
    estimatedBranches: z.coerce.number().int().min(1).max(5_000),
    preferredBillingInterval: z.enum(["MONTHLY", "ANNUAL"]).default("ANNUAL"),
    requirementsNote: z.string().trim().max(1500).optional(),
  })
  .strict();

export function getPrimaryUsageMetricForCategory(
  category: SubscriptionCategory,
): string {
  return category === "ENTERPRISE" ? "ORG_INTEGRATION_QUOTA" : "AI_USAGE_QUOTA";
}

export async function getBillingCustomerForOwner(params: {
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
    ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    accessMode: "READ",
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
      const existing =
        owner.ownerType === "USER"
          ? await tx.billingCustomer.findFirst({
              where: { ownerType: "USER", ownerUserId: owner.ownerUserId },
            })
          : await tx.billingCustomer.findFirst({
              where: {
                ownerType: "ORGANIZATION",
                ownerOrganizationId: owner.ownerOrganizationId,
              },
            });

      if (existing) {
        return existing;
      }

      return ensureBillingCustomerInTx(tx, {
        owner,
        fallbackActor: params.actor,
      });
    },
  );
}

export async function getInvoiceDetailForOwner(params: {
  readonly actor: VerifiedAuthActor;
  readonly invoiceId: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  if (!z.string().uuid().safeParse(params.invoiceId).success) {
    throw new ValidationError("invoiceId must be a valid UUID.");
  }
  const prisma = params.prisma ?? getPrismaClient();
  const isFinanceAdmin = hasPlatformPermission(
    params.actor.platformRoles,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
  );

  const invoice = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: isFinanceAdmin ? "PLATFORM_ADMIN" : "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.invoice.findUnique({
        where: { id: params.invoiceId },
        include: {
          billingCustomer: true,
          lineItems: { orderBy: { createdAt: "asc" } },
          adjustments: { orderBy: { createdAt: "asc" } },
          payments: {
            include: {
              attempts: { orderBy: { attemptNumber: "asc" } },
              refunds: { orderBy: { createdAt: "desc" } },
            },
            orderBy: { createdAt: "desc" },
          },
          refunds: { orderBy: { createdAt: "desc" } },
          subscription: {
            include: {
              plan: true,
              planPrice: true,
            },
          },
        },
      }),
  );

  if (!invoice) {
    throw new NotFoundError("Invoice was not found.");
  }

  if (!isFinanceAdmin) {
    if (invoice.ownerType === "USER") {
      if (invoice.ownerUserId !== params.actor.userId) {
        throw new AuthorizationError(
          "You are not authorized to view this invoice.",
        );
      }
    } else if (invoice.ownerOrganizationId) {
      await authorizeBillingOwnerForCategory({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: invoice.ownerOrganizationId,
        accessMode: "READ",
        requestId: params.requestId,
        prisma,
      });
    } else {
      throw new AuthorizationError("Invoice ownership could not be verified.");
    }
  }

  return invoice;
}

export async function listRefundsForOwner(params: {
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
    ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    accessMode: "READ",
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
    async (tx) =>
      tx.refund.findMany({
        where:
          owner.ownerType === "USER"
            ? {
                ownerType: "USER",
                ownerUserId: owner.ownerUserId,
              }
            : {
                ownerType: "ORGANIZATION",
                ownerOrganizationId: owner.ownerOrganizationId,
              },
        include: {
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              totalPayableMinor: true,
              status: true,
            },
          },
          paymentTransaction: {
            select: {
              id: true,
              provider: true,
              environmentMode: true,
              isSimulated: true,
              status: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
  );
}

export async function previewSubscriptionProration(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = prorationPreviewSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category: data.category,
    ...(data.organizationId ? { organizationId: data.organizationId } : {}),
    accessMode: "READ",
    requestId: params.requestId,
    prisma,
  });

  const currentEffective = await getEffectiveSubscriptionForOwner({
    actor: params.actor,
    category: data.category,
    ...(data.organizationId ? { organizationId: data.organizationId } : {}),
    now,
    requestId: params.requestId,
    prisma,
  });

  const targetData = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const targetPlan = await tx.subscriptionPlan.findFirst({
        where: {
          code: data.targetPlanCode,
          category: data.category,
          isActive: true,
        },
        include: {
          prices: {
            where: {
              billingInterval: data.targetBillingInterval,
              isActive: true,
            },
            orderBy: { version: "desc" },
            take: 1,
          },
        },
      });
      if (!targetPlan) {
        throw new NotFoundError(
          `Active plan ${data.targetPlanCode} was not found in category ${data.category}.`,
        );
      }
      const targetPrice = targetPlan.prices[0];
      if (!targetPrice) {
        throw new NotFoundError(
          `Active ${data.targetBillingInterval} price was not found for plan ${data.targetPlanCode}.`,
        );
      }

      const currentSub = currentEffective.subscriptionId
        ? await tx.subscription.findUnique({
            where: { id: currentEffective.subscriptionId },
            include: { plan: true, planPrice: true },
          })
        : null;

      return { targetPlan, targetPrice, currentSub };
    },
  );

  if (targetData.targetPrice.pricingMode === "CUSTOM_QUOTE") {
    return {
      pricingMode: "CUSTOM_QUOTE" as const,
      targetPlanCode: targetData.targetPlan.code,
      targetPlanName: targetData.targetPlan.displayName,
      billingInterval: data.targetBillingInterval,
      requiresQuotation: true as const,
      subtotalMinor: null,
      prorationCreditMinor: "0",
      couponDiscountMinor: "0",
      totalPayableMinor: null,
      currency: "BDT" as const,
      couponApplied: null,
    };
  }

  const baseChargeMinor = targetData.targetPrice.unitAmountMinor ?? 0n;
  let upgradeProration: {
    readonly unusedCreditMinor: bigint;
    readonly targetRemainingChargeMinor: bigint;
    readonly currentPlanDisplayName: string;
  } | null = null;
  let prorationDetails: ReturnType<typeof calculateUpgradeProrationPreview> | null =
    null;

  const currentSub = targetData.currentSub;
  if (
    currentSub &&
    (currentSub.status === "ACTIVE" || currentSub.status === "PAST_DUE") &&
    currentSub.currentPeriodStart &&
    currentSub.currentPeriodEnd &&
    currentSub.currentPeriodEnd.getTime() > now.getTime() &&
    currentSub.planPrice &&
    currentSub.planPrice.unitAmountMinor &&
    currentSub.planPrice.unitAmountMinor > 0n
  ) {
    const preview = calculateUpgradeProrationPreview({
      currentPeriodStart: currentSub.currentPeriodStart,
      currentPeriodEnd: currentSub.currentPeriodEnd,
      effectiveAt: now,
      currentPeriodAmountMinor: currentSub.planPrice.unitAmountMinor,
      targetPeriodAmountMinor: baseChargeMinor,
    });
    prorationDetails = preview;
    upgradeProration = {
      unusedCreditMinor: BigInt(preview.unusedCreditMinor),
      targetRemainingChargeMinor: BigInt(preview.targetRemainingChargeMinor),
      currentPlanDisplayName: currentSub.plan.displayName,
    };
  }

  let couponDiscount: {
    readonly redemptionId: string;
    readonly couponCode: string;
    readonly discountAmountMinor: bigint;
  } | null = null;
  let couponApplied: {
    readonly code: string;
    readonly discountMinor: bigint;
    readonly discountFormatted: string;
  } | null = null;

  if (data.couponCode) {
    const validation = await validateCouponForTarget({
      actor: params.actor,
      input: {
        code: data.couponCode,
        category: data.category,
        planCode: targetData.targetPlan.code,
        billingInterval: data.targetBillingInterval,
        ...(owner.ownerType === "ORGANIZATION" && owner.ownerOrganizationId
          ? { organizationId: owner.ownerOrganizationId }
          : {}),
      },
      now,
      requestId: params.requestId,
      prisma,
    });
    const discMinor = BigInt(validation.discountAmountMinor);
    couponDiscount = {
      redemptionId: "preview",
      couponCode: validation.code,
      discountAmountMinor: discMinor,
    };
    couponApplied = {
      code: validation.code,
      discountMinor: discMinor,
      discountFormatted: formatBdt(bdtFromPaisa(discMinor)),
    };
  }

  const periodEnd = new Date(
    now.getTime() +
      (data.targetBillingInterval === "ANNUAL" ? 365 : 30) * 86_400_000,
  );

  const breakdown = computeSubscriptionInvoiceBreakdown({
    planDisplayName: targetData.targetPlan.displayName,
    planCode: targetData.targetPlan.code,
    planPriceId: targetData.targetPrice.id,
    pricingMode: targetData.targetPrice.pricingMode,
    unitAmountMinor: targetData.targetPrice.unitAmountMinor,
    customAgreedAmountMinor: null,
    customAgreementRef: null,
    periodStart: now,
    periodEnd,
    upgradeProration,
    couponDiscount,
  });

  return {
    pricingMode: targetData.targetPrice.pricingMode,
    targetPlanCode: targetData.targetPlan.code,
    targetPlanName: targetData.targetPlan.displayName,
    billingInterval: data.targetBillingInterval,
    requiresQuotation: false as const,
    baseChargeMinor,
    baseChargeFormatted: formatBdt(bdtFromPaisa(baseChargeMinor)),
    prorationCreditMinor: upgradeProration?.unusedCreditMinor ?? 0n,
    prorationCreditFormatted: formatBdt(
      bdtFromPaisa(upgradeProration?.unusedCreditMinor ?? 0n),
    ),
    couponDiscountMinor: breakdown.discountTotalMinor,
    couponDiscountFormatted: formatBdt(
      bdtFromPaisa(breakdown.discountTotalMinor),
    ),
    subtotalMinor: breakdown.subtotalMinor,
    totalPayableMinor: breakdown.totalPayableMinor,
    totalPayableFormatted: formatBdt(bdtFromPaisa(breakdown.totalPayableMinor)),
    currency: "BDT" as const,
    prorationDetails,
    couponApplied,
  };
}

export async function submitEnterpriseQuotationRequest(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly clientIp?: string;
  readonly userAgent?: string | null;
  readonly prisma?: PrismaClient;
}) {
  const parsed = enterpriseQuoteSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => i.message).join("; "),
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();

  let tenantId: string | null = null;
  if (data.organizationId) {
    const owner = await authorizeBillingOwnerForCategory({
      actor: params.actor,
      category: "ENTERPRISE",
      organizationId: data.organizationId,
      accessMode: "READ",
      requestId: params.requestId,
      prisma,
    });
    tenantId = owner.tenantId;
  }

  const quoteReference = `MS-EQ-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomUUID()
    .slice(0, 6)
    .toUpperCase()}`;

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "BILLING_LEDGER",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId,
        targetType: "enterprise_quotation_request",
        targetId: quoteReference,
        actorScope: "USER",
        requestId: params.requestId,
        ...(params.clientIp ? { clientIp: params.clientIp } : {}),
        ...(params.userAgent !== undefined
          ? { userAgent: params.userAgent }
          : {}),
        metadata: {
          operation: "ENTERPRISE_QUOTATION_REQUESTED",
          quoteReference,
          organizationId: data.organizationId ?? null,
          organizationName: data.organizationName,
          contactName: data.contactName,
          contactEmail: data.contactEmail,
          contactPhone: data.contactPhone ?? null,
          estimatedStaffSeats: data.estimatedStaffSeats,
          estimatedBranches: data.estimatedBranches,
          preferredBillingInterval: data.preferredBillingInterval,
          requirementsNote: data.requirementsNote ?? null,
          status: "PENDING_REVIEW",
        },
      });
      return {
        quoteReference,
        status: "PENDING_REVIEW" as const,
        organizationId: data.organizationId ?? null,
        organizationName: data.organizationName,
        estimatedStaffSeats: data.estimatedStaffSeats,
        estimatedBranches: data.estimatedBranches,
        preferredBillingInterval: data.preferredBillingInterval,
        submittedAt: new Date().toISOString(),
      };
    },
  );
}

export async function listEnterpriseQuotationRequests(params: {
  readonly actor: VerifiedAuthActor;
  readonly scope: "SELF" | "ADMIN";
  readonly organizationId?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  if (params.scope === "ADMIN") {
    await requirePlatformPermission(
      params.actor,
      PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
      { requestId: params.requestId },
    );
  }

  let tenantId: string | undefined;
  if (params.organizationId && params.scope === "SELF") {
    const owner = await authorizeBillingOwnerForCategory({
      actor: params.actor,
      category: "ENTERPRISE",
      organizationId: params.organizationId,
      accessMode: "READ",
      requestId: params.requestId,
      prisma,
    });
    tenantId = owner.tenantId ?? undefined;
  }

  const events = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: params.scope === "ADMIN" ? "PLATFORM_ADMIN" : "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.auditEvent.findMany({
        where: {
          targetType: "enterprise_quotation_request",
          ...(params.scope === "SELF"
            ? tenantId
              ? { tenantId }
              : { actorUserId: params.actor.userId }
            : {}),
        },
        orderBy: { occurredAt: "desc" },
        take: 30,
      }),
  );

  return events.map((ev) => ({
    id: ev.id,
    quoteReference: ev.targetId ?? ev.id,
    createdAt: ev.occurredAt,
    userId: ev.actorUserId,
    tenantId: ev.tenantId,
    details: ev.metadata,
  }));
}

export async function getOrganizationSubscriptionOverview(params: {
  readonly actor: VerifiedAuthActor;
  readonly organizationId?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category: "ENTERPRISE",
    ...(params.organizationId ? { organizationId: params.organizationId } : {}),
    accessMode: "READ",
    requestId: params.requestId,
    prisma,
  });

  if (!owner.ownerOrganizationId) {
    throw new AuthorizationError(
      "Active verified organization workspace is required.",
    );
  }
  const orgId = owner.ownerOrganizationId;

  const [subscription, entitlements, usage, invoices, payments, refunds, quotes] =
    await Promise.all([
      getEffectiveSubscriptionForOwner({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: orgId,
        requestId: params.requestId,
        prisma,
      }),
      resolveEffectiveEntitlements({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: orgId,
        requestId: params.requestId,
        prisma,
      }),
      getUsageSummaryForOwner({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: orgId,
        metricKey: getPrimaryUsageMetricForCategory("ENTERPRISE"),
        requestId: params.requestId,
        prisma,
      }),
      listInvoicesForOwner({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: orgId,
        requestId: params.requestId,
        prisma,
      }),
      listPaymentTransactionsForOwner({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: orgId,
        requestId: params.requestId,
        prisma,
      }),
      listRefundsForOwner({
        actor: params.actor,
        category: "ENTERPRISE",
        organizationId: orgId,
        requestId: params.requestId,
        prisma,
      }),
      listEnterpriseQuotationRequests({
        actor: params.actor,
        scope: "SELF",
        organizationId: orgId,
        requestId: params.requestId,
        prisma,
      }),
    ]);

  const orgSummary = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.organization.findUnique({
        where: { id: orgId },
        select: {
          id: true,
          name: true,
          type: true,
          status: true,
          _count: {
            select: {
              members: { where: { status: "ACTIVE" } },
              branches: { where: { isActive: true } },
            },
          },
        },
      }),
  );

  return {
    organization: orgSummary,
    subscription,
    entitlements,
    usage,
    invoices,
    payments,
    refunds,
    quotationRequests: quotes,
  };
}

export async function listAdminSubscriptions(params: {
  readonly actor: VerifiedAuthActor;
  readonly category?: SubscriptionCategory;
  readonly status?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
    { requestId: params.requestId },
  );

  const subscriptions = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.subscription.findMany({
        where: {
          ...(params.category ? { category: params.category } : {}),
          ...(params.status
            ? {
                status: params.status as
                  | "INCOMPLETE"
                  | "TRIALING"
                  | "ACTIVE"
                  | "PAST_DUE"
                  | "EXPIRED"
                  | "CANCELED",
              }
            : {}),
        },
        include: {
          plan: {
            select: {
              id: true,
              code: true,
              displayName: true,
              category: true,
              tierCode: true,
            },
          },
          planPrice: {
            select: {
              id: true,
              version: true,
              billingInterval: true,
              pricingMode: true,
              unitAmountMinor: true,
            },
          },
          ownerUser: {
            select: { id: true, email: true, name: true },
          },
          ownerOrganization: {
            select: { id: true, name: true, status: true },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
  );

  return { subscriptions };
}

export async function listAdminCoupons(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
    { requestId: params.requestId },
  );

  const coupons = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.coupon.findMany({
        include: {
          _count: {
            select: { redemptions: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
  );

  return { coupons };
}

export async function listAdminBillingOverview(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
    { requestId: params.requestId },
  );

  const env = getServerEnv();

  const [revenueReport, billingData, quotationRequests] = await Promise.all([
    getSeparatedFinancialRevenueReport({
      actor: params.actor,
      requestId: params.requestId,
      prisma,
    }),
    withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
        const [invoices, payments, refunds, journals] = await Promise.all([
          tx.invoice.findMany({
            include: {
              billingCustomer: {
                select: { legalName: true, billingEmail: true },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
          tx.paymentTransaction.findMany({
            include: {
              invoice: { select: { invoiceNumber: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
          tx.refund.findMany({
            include: {
              invoice: { select: { invoiceNumber: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
          tx.ledgerJournal.findMany({
            include: {
              entries: {
                include: {
                  account: {
                    select: { code: true, name: true, accountType: true },
                  },
                },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 30,
          }),
        ]);
        return { invoices, payments, refunds, journals };
      },
    ),
    listEnterpriseQuotationRequests({
      actor: params.actor,
      scope: "ADMIN",
      requestId: params.requestId,
      prisma,
    }),
  ]);

  return {
    environmentSafety: {
      appEnv: env.APP_ENV,
      livePaymentsEnabled: env.LIVE_PAYMENTS_ENABLED,
      sandboxPaymentsEnabled: env.SANDBOX_PAYMENTS_ENABLED,
      bkashLiveEnabled: env.BKASH_LIVE_ENABLED,
      sslcommerzLiveEnabled: env.SSLCOMMERZ_LIVE_ENABLED,
    },
    revenueReport,
    ...billingData,
    quotationRequests,
  };
}

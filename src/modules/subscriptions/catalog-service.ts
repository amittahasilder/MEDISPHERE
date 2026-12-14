import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import {
  SYSTEM_AUTH_ACTOR_ID,
  writeSecurityAuditInTransaction,
} from "@/modules/auth";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  requirePlatformPermission,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
} from "@/platform/errors";
import { bdtFromPaisa, formatBdt } from "@/platform/money";
import { DEV_SUBSCRIPTION_CATALOG } from "./domain/catalog";

const publishPlanPriceSchema = z.object({
  planCode: z.string().trim().min(3).max(60),
  billingInterval: z.enum(["MONTHLY", "ANNUAL"]),
  pricingMode: z.enum(["FREE", "FIXED", "CUSTOM_QUOTE"]),
  unitAmountMinor: z
    .union([z.number().int().nonnegative(), z.string().regex(/^\d+$/), z.null()])
    .optional(),
  isDevPlaceholder: z.boolean().default(true),
});

export interface PublicPlanPriceProjection {
  readonly id: string;
  readonly billingInterval: "MONTHLY" | "ANNUAL";
  readonly pricingMode: "FREE" | "FIXED" | "CUSTOM_QUOTE";
  readonly currency: "BDT";
  readonly unitAmountMinor: string | null;
  readonly formattedBdt: string;
  readonly version: number;
  readonly isDevPlaceholder: boolean;
  readonly effectiveFrom: string;
}

export interface PublicPlanEntitlementProjection {
  readonly featureKey: string;
  readonly valueType: "BOOLEAN" | "INTEGER" | "UNLIMITED";
  readonly boolValue: boolean | null;
  readonly intLimit: string | null;
  readonly requiresContractConfig: boolean;
}

export interface PublicSubscriptionPlanProjection {
  readonly id: string;
  readonly code: string;
  readonly category: "PATIENT" | "DOCTOR" | "ENTERPRISE";
  readonly tierCode: string;
  readonly displayName: string;
  readonly description: string;
  readonly allowedOwnerType: "USER" | "ORGANIZATION";
  readonly trialEligible: boolean;
  readonly defaultTrialDays: number;
  readonly sortOrder: number;
  readonly prices: readonly PublicPlanPriceProjection[];
  readonly entitlements: readonly PublicPlanEntitlementProjection[];
}

/**
 * Deterministic, idempotent catalog seeder for all 9 MediSphere plans across
 * PATIENT, DOCTOR, and ENTERPRISE categories (development placeholder BDT prices).
 *
 * Idempotency Guarantee:
 * - Re-running never creates duplicate `PlanPrice` versions or alters historical
 *   immutable price rows; it inserts missing initial `v1` active prices and
 *   syncs non-financial plan metadata and commercial feature definitions.
 */
export async function seedSubscriptionCatalog(params: {
  readonly prisma?: PrismaClient;
  readonly actorUserId?: string;
  readonly requestId: string;
}): Promise<{
  readonly plansSeeded: number;
  readonly initialPricesCreated: number;
  readonly entitlementsSynced: number;
}> {
  const prisma = params.prisma ?? getPrismaClient();
  const actorUserId = params.actorUserId ?? SYSTEM_AUTH_ACTOR_ID;

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        let initialPricesCreated = 0;
        let entitlementsSynced = 0;

        for (const def of DEV_SUBSCRIPTION_CATALOG) {
          const allowedOwner = def.allowedOwnerTypes[0] ?? "USER";
          const plan = await tx.subscriptionPlan.upsert({
            where: { code: def.code },
            update: {
              displayName: def.displayName,
              description: def.description,
              allowedOwnerType: allowedOwner,
              trialEligible: def.trialEligible,
              defaultTrialDays: def.defaultTrialDays,
              sortOrder: def.sortOrder,
              isActive: true,
            },
            create: {
              code: def.code,
              category: def.category,
              tierCode: def.tier,
              displayName: def.displayName,
              description: def.description,
              allowedOwnerType: allowedOwner,
              trialEligible: def.trialEligible,
              defaultTrialDays: def.defaultTrialDays,
              sortOrder: def.sortOrder,
              isActive: true,
            },
          });

          for (const interval of ["MONTHLY", "ANNUAL"] as const) {
            const existingActive = await tx.planPrice.findFirst({
              where: {
                planId: plan.id,
                billingInterval: interval,
                currency: "BDT",
                isActive: true,
              },
            });
            if (!existingActive) {
              const priceDef = def.prices[interval];
              const v1Exists = await tx.planPrice.findUnique({
                where: {
                  planId_billingInterval_currency_version: {
                    planId: plan.id,
                    billingInterval: interval,
                    currency: "BDT",
                    version: 1,
                  },
                },
              });
              if (!v1Exists) {
                await tx.planPrice.create({
                  data: {
                    planId: plan.id,
                    billingInterval: interval,
                    pricingMode: priceDef.pricingMode,
                    currency: "BDT",
                    unitAmountMinor:
                      priceDef.pricingMode === "CUSTOM_QUOTE"
                        ? null
                        : (priceDef.amount?.paisa ?? 0n),
                    version: 1,
                    isDevPlaceholder: true,
                    isActive: true,
                    createdByUserId:
                      actorUserId === SYSTEM_AUTH_ACTOR_ID ? null : actorUserId,
                  },
                });
                initialPricesCreated += 1;
              }
            }
          }

          for (const feat of def.featureDefinitions) {
            await tx.planEntitlement.upsert({
              where: {
                planId_featureKey: {
                  planId: plan.id,
                  featureKey: feat.featureKey,
                },
              },
              update: {
                valueType: feat.valueType,
                boolValue: feat.boolValue,
                intLimit: feat.intLimit,
                requiresContractConfig: Boolean(feat.requiresContractConfig),
                isPublicVisible: true,
              },
              create: {
                planId: plan.id,
                featureKey: feat.featureKey,
                valueType: feat.valueType,
                boolValue: feat.boolValue,
                intLimit: feat.intLimit,
                requiresContractConfig: Boolean(feat.requiresContractConfig),
                isPublicVisible: true,
              },
            });
            entitlementsSynced += 1;
          }
        }

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "SUBSCRIPTION",
          severity: "INFO",
          userId: actorUserId === SYSTEM_AUTH_ACTOR_ID ? null : actorUserId,
          tenantId: null,
          targetType: "subscription_catalog",
          targetId: "all_nine_plans",
          actorScope: "SYSTEM",
          requestId: params.requestId,
          metadata: {
            operation: "CATALOG_SEEDED",
            plansCount: DEV_SUBSCRIPTION_CATALOG.length,
            initialPricesCreated,
            entitlementsSynced,
          },
        });

        return {
          plansSeeded: DEV_SUBSCRIPTION_CATALOG.length,
          initialPricesCreated,
          entitlementsSynced,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError("Concurrent catalog seeding conflict.");
    }
    throw error;
  }
}

/**
 * Safe public projection of active plans, active versioned BDT prices, and
 * public commercial features. Converts `BigInt` values safely and never exposes
 * internal operator IDs or unpublished pricing drafts.
 */
export async function getPublicSubscriptionCatalog(params: {
  readonly category?: "PATIENT" | "DOCTOR" | "ENTERPRISE";
  readonly prisma?: PrismaClient;
} = {}): Promise<readonly PublicSubscriptionPlanProjection[]> {
  const prisma = params.prisma ?? getPrismaClient();

  const plans = await prisma.subscriptionPlan.findMany({
    where: {
      isActive: true,
      ...(params.category ? { category: params.category } : {}),
    },
    include: {
      prices: {
        where: { isActive: true },
        orderBy: [{ billingInterval: "asc" }, { version: "desc" }],
      },
      entitlements: {
        where: { isPublicVisible: true },
        orderBy: { featureKey: "asc" },
      },
    },
    orderBy: [{ category: "asc" }, { sortOrder: "asc" }],
  });

  return Object.freeze(
    plans.map((plan) =>
      Object.freeze({
        id: plan.id,
        code: plan.code,
        category: plan.category,
        tierCode: plan.tierCode,
        displayName: plan.displayName,
        description: plan.description,
        allowedOwnerType: plan.allowedOwnerType,
        trialEligible: plan.trialEligible,
        defaultTrialDays: plan.defaultTrialDays,
        sortOrder: plan.sortOrder,
        prices: Object.freeze(
          plan.prices.map((price) =>
            Object.freeze({
              id: price.id,
              billingInterval: price.billingInterval,
              pricingMode: price.pricingMode,
              currency: "BDT" as const,
              unitAmountMinor:
                price.unitAmountMinor !== null
                  ? price.unitAmountMinor.toString()
                  : null,
              formattedBdt:
                price.pricingMode === "CUSTOM_QUOTE" ||
                price.unitAmountMinor === null
                  ? "Custom Quotation"
                  : formatBdt(bdtFromPaisa(price.unitAmountMinor)),
              version: price.version,
              isDevPlaceholder: price.isDevPlaceholder,
              effectiveFrom: price.effectiveFrom.toISOString(),
            }),
          ),
        ),
        entitlements: Object.freeze(
          plan.entitlements.map((e) =>
            Object.freeze({
              featureKey: e.featureKey,
              valueType: e.valueType,
              boolValue: e.boolValue,
              intLimit: e.intLimit !== null ? e.intLimit.toString() : null,
              requiresContractConfig: e.requiresContractConfig,
            }),
          ),
        ),
      }),
    ),
  );
}

/**
 * Publishes an immutable `version + 1` active price row for an existing plan.
 * Historical prices remain intact for existing subscriber grandfathering and auditability.
 * Restricted strictly to MFA + recent-auth verified `FINANCE_ADMIN` or `SUPER_ADMIN`.
 */
export async function publishPlanPriceVersion(params: {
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

  const parsed = publishPlanPriceSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid price version payload.",
    );
  }

  const { planCode, billingInterval, pricingMode, isDevPlaceholder } =
    parsed.data;
  const rawMinor =
    parsed.data.unitAmountMinor !== undefined &&
    parsed.data.unitAmountMinor !== null
      ? BigInt(parsed.data.unitAmountMinor)
      : null;

  if (pricingMode === "CUSTOM_QUOTE" && rawMinor !== null) {
    throw new ValidationError(
      "CUSTOM_QUOTE pricing must have null amount and cannot be set to zero.",
    );
  }
  if (pricingMode === "FREE" && rawMinor !== 0n) {
    throw new ValidationError("FREE pricing must use exact amount 0.");
  }
  if (pricingMode === "FIXED" && (rawMinor === null || rawMinor <= 0n)) {
    throw new ValidationError(
      "FIXED pricing requires a positive integer minor-unit amount.",
    );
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
        const plan = await tx.subscriptionPlan.findUnique({
          where: { code: planCode },
        });
        if (!plan) {
          throw new NotFoundError(`Subscription plan "${planCode}" not found.`);
        }

        if (plan.tierCode === "ENTERPRISE" && pricingMode === "FREE") {
          throw new ValidationError(
            "Enterprise custom plan can never be priced as a zero-cost free tier.",
          );
        }

        const latest = await tx.planPrice.findFirst({
          where: {
            planId: plan.id,
            billingInterval,
            currency: "BDT",
          },
          orderBy: { version: "desc" },
        });

        const now = new Date();
        await tx.planPrice.updateMany({
          where: {
            planId: plan.id,
            billingInterval,
            currency: "BDT",
            isActive: true,
          },
          data: {
            isActive: false,
            effectiveTo: now,
          },
        });

        const nextVersion = (latest?.version ?? 0) + 1;
        const created = await tx.planPrice.create({
          data: {
            planId: plan.id,
            billingInterval,
            pricingMode,
            currency: "BDT",
            unitAmountMinor: rawMinor,
            version: nextVersion,
            isDevPlaceholder,
            effectiveFrom: now,
            isActive: true,
            createdByUserId: params.actor.userId,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "SUBSCRIPTION",
          severity: "WARNING",
          userId: params.actor.userId,
          tenantId: null,
          targetType: "plan_price",
          targetId: created.id,
          actorScope: "PLATFORM_ADMIN",
          requestId: params.requestId,
          ...(params.clientIp !== undefined
            ? { clientIp: params.clientIp }
            : {}),
          ...(params.userAgent !== undefined
            ? { userAgent: params.userAgent }
            : {}),
          metadata: {
            operation: "PLAN_PRICE_VERSION_PUBLISHED",
            planCode,
            billingInterval,
            pricingMode,
            version: nextVersion,
          },
        });

        return {
          id: created.id,
          planCode,
          billingInterval: created.billingInterval,
          pricingMode: created.pricingMode,
          unitAmountMinor:
            created.unitAmountMinor !== null
              ? created.unitAmountMinor.toString()
              : null,
          version: created.version,
          isDevPlaceholder: created.isDevPlaceholder,
          isActive: created.isActive,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  } catch (error) {
    if (isSerializationConflictError(error)) {
      throw new ConflictError(
        "Price version changed concurrently; please retry.",
      );
    }
    throw error;
  }
}

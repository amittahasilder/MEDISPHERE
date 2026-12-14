import "server-only";
import {
  Prisma,
  type PrismaClient,
  type SubscriptionCategory,
  type UsageRecordAction,
} from "@/generated/prisma/client";
import { z } from "zod";
import { ORGANIZATION_PERMISSIONS } from "@/platform/authz";
import {
  requireActiveAccount,
  requireVerifiedEmail,
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withUserAccountTransaction,
  type TenantTransactionClient,
} from "@/platform/db/tenant-context";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
  isUniqueConstraintError,
} from "@/platform/errors";
import { formatBillingPeriodForDhaka } from "./domain/billing-math";
import {
  evaluateFeatureFromSnapshot,
  resolveEffectiveEntitlementsInTx,
  type OwnerScopeTarget,
} from "./entitlement-service";

/**
 * MediSphere Usage Reset Rules (Monthly & Annual Subscriptions):
 * - All monthly consumable quotas (e.g., `AI_USAGE_QUOTA`) use canonical UTC
 *   calendar month windows (`[YYYY-MM-01T00:00:00Z, next-month-01T00:00:00Z)`).
 * - Annual subscribers still receive a fresh monthly reset at each UTC calendar
 *   month boundary rather than accumulating or waiting 12 months.
 * - `usage_meters` rows are keyed strictly by `(owner, category, metricKey, windowStart)`,
 *   NEVER by `subscriptionId`, `planId`, or `billingInterval`. Consequently:
 *   - Switching plans (`FREE` -> `PLUS` or `PRO` -> `ELITE`) mid-month preserves
 *     prior `consumedUnits` and `reservedUnits` (prevents reset abuse).
 *   - Switching billing intervals (`MONTHLY` <-> `ANNUAL`) mid-month preserves
 *     prior `consumedUnits` and `reservedUnits`.
 *   - Downgrading to a lower cap never deletes history; remaining quota becomes
 *     `max(0, newLimit - consumedUnits - reservedUnits)`.
 */

export interface MonthlyUsageWindow {
  readonly windowStart: Date;
  readonly windowEnd: Date;
  readonly displayDhaka: {
    readonly startDhaka: string;
    readonly endDhaka: string;
  };
}

export function getMonthlyUsageWindowUtc(atDate: Date = new Date()): MonthlyUsageWindow {
  const year = atDate.getUTCFullYear();
  const month = atDate.getUTCMonth();
  const windowStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const windowEnd = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));
  return Object.freeze({
    windowStart,
    windowEnd,
    displayDhaka: formatBillingPeriodForDhaka(windowStart, windowEnd),
  });
}

const usageConsumeOrReserveSchema = z.object({
  category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
  organizationId: z.string().uuid().optional(),
  metricKey: z.string().trim().min(2).max(80),
  units: z.union([z.bigint(), z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)]),
  idempotencyKey: z.string().trim().min(4).max(128),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const reservationFinalizeSchema = z.object({
  category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
  organizationId: z.string().uuid().optional(),
  reservationId: z.string().uuid(),
  units: z
    .union([z.bigint(), z.number().int().positive(), z.string().regex(/^[1-9]\d*$/)])
    .optional(),
  idempotencyKey: z.string().trim().min(4).max(128),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export interface UsageMutationResult {
  readonly meterId: string;
  readonly recordId: string;
  readonly action: UsageRecordAction;
  readonly metricKey: string;
  readonly category: SubscriptionCategory;
  readonly idempotentReplay: boolean;
  readonly consumedUnits: string;
  readonly reservedUnits: string;
  readonly limitUnits: string | null;
  readonly isUnlimited: boolean;
  readonly remainingUnits: string | null;
  readonly windowStartIso: string;
  readonly windowEndIso: string;
}

async function runUsageOwnerTx<T>(
  params: {
    readonly actor: VerifiedAuthActor;
    readonly category: SubscriptionCategory;
    readonly organizationId?: string | undefined;
    readonly requestId: string;
    readonly prisma: PrismaClient;
  },
  fn: (tx: TenantTransactionClient, owner: OwnerScopeTarget) => Promise<T>,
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
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_READ,
    {
      ...(params.organizationId ? { organizationId: params.organizationId } : {}),
      requestId: params.requestId,
      prisma: params.prisma,
      transactionOptions: {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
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

interface LockedMeterRow {
  readonly id: string;
  readonly consumed_units: bigint;
  readonly reserved_units: bigint;
  readonly window_start: Date;
  readonly window_end: Date;
}

async function ensureAndLockUsageMeter(
  tx: TenantTransactionClient,
  owner: OwnerScopeTarget,
  metricKey: string,
  window: MonthlyUsageWindow,
): Promise<LockedMeterRow> {
  if (owner.ownerType === "USER") {
    await tx.$executeRaw`
      INSERT INTO public.usage_meters (
        owner_type,
        owner_user_id,
        owner_organization_id,
        tenant_id,
        category,
        metric_key,
        window_start,
        window_end,
        consumed_units,
        reserved_units,
        updated_at
      )
      VALUES (
        'USER'::"SubscriptionOwnerType",
        ${owner.ownerUserId}::uuid,
        NULL,
        NULL,
        ${owner.category}::"SubscriptionCategory",
        ${metricKey},
        ${window.windowStart},
        ${window.windowEnd},
        0,
        0,
        NOW()
      )
      ON CONFLICT ("owner_user_id", "category", "metric_key", "window_start")
      WHERE "owner_type" = 'USER'
      DO NOTHING
    `;

    const rows = await tx.$queryRaw<LockedMeterRow[]>`
      SELECT id::text, consumed_units, reserved_units, window_start, window_end
      FROM public.usage_meters
      WHERE owner_type = 'USER'::"SubscriptionOwnerType"
        AND owner_user_id = ${owner.ownerUserId}::uuid
        AND category = ${owner.category}::"SubscriptionCategory"
        AND metric_key = ${metricKey}
        AND window_start = ${window.windowStart}
      FOR UPDATE
    `;
    if (!rows[0]) {
      throw new ConflictError("Failed to lock user usage meter.");
    }
    return rows[0];
  }

  await tx.$executeRaw`
    INSERT INTO public.usage_meters (
      owner_type,
      owner_user_id,
      owner_organization_id,
      tenant_id,
      category,
      metric_key,
      window_start,
      window_end,
      consumed_units,
      reserved_units,
      updated_at
    )
    VALUES (
      'ORGANIZATION'::"SubscriptionOwnerType",
      NULL,
      ${owner.ownerOrganizationId}::uuid,
      ${owner.tenantId}::uuid,
      'ENTERPRISE'::"SubscriptionCategory",
      ${metricKey},
      ${window.windowStart},
      ${window.windowEnd},
      0,
      0,
      NOW()
    )
    ON CONFLICT ("owner_organization_id", "category", "metric_key", "window_start")
    WHERE "owner_type" = 'ORGANIZATION'
    DO NOTHING
  `;

  const rows = await tx.$queryRaw<LockedMeterRow[]>`
    SELECT id::text, consumed_units, reserved_units, window_start, window_end
    FROM public.usage_meters
    WHERE owner_type = 'ORGANIZATION'::"SubscriptionOwnerType"
      AND owner_organization_id = ${owner.ownerOrganizationId}::uuid
      AND category = 'ENTERPRISE'::"SubscriptionCategory"
      AND metric_key = ${metricKey}
      AND window_start = ${window.windowStart}
    FOR UPDATE
  `;
  if (!rows[0]) {
    throw new ConflictError("Failed to lock organization usage meter.");
  }
  return rows[0];
}

function buildRemainingString(
  consumed: bigint,
  reserved: bigint,
  isUnlimited: boolean,
  intLimit: bigint | null,
): string | null {
  if (isUnlimited) return null;
  const limit = intLimit ?? 0n;
  const used = consumed + reserved;
  const rem = limit > used ? limit - used : 0n;
  return rem.toString();
}

async function consumeOrReserveUsage(
  action: "CONSUME" | "RESERVE",
  params: {
    readonly actor: VerifiedAuthActor;
    readonly input: unknown;
    readonly now?: Date;
    readonly requestId: string;
    readonly prisma?: PrismaClient;
  },
): Promise<UsageMutationResult> {
  const parsed = usageConsumeOrReserveSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid usage metering payload.",
    );
  }

  const data = parsed.data;
  const units = BigInt(data.units);
  if (units <= 0n) {
    throw new ValidationError("Usage units must be strictly positive.");
  }

  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();
  const window = getMonthlyUsageWindowUtc(now);

  try {
    return await runUsageOwnerTx(
      {
        actor: params.actor,
        category: data.category,
        organizationId: data.organizationId,
        requestId: params.requestId,
        prisma,
      },
      async (tx, owner) => {
        // Idempotent replay check before mutating counters
        const existingRecord = await tx.usageRecord.findFirst({
          where:
            owner.ownerType === "USER"
              ? {
                  ownerType: "USER",
                  ownerUserId: owner.ownerUserId,
                  category: owner.category,
                  metricKey: data.metricKey,
                  action,
                  idempotencyKey: data.idempotencyKey,
                }
              : {
                  ownerType: "ORGANIZATION",
                  ownerOrganizationId: owner.ownerOrganizationId,
                  category: owner.category,
                  metricKey: data.metricKey,
                  action,
                  idempotencyKey: data.idempotencyKey,
                },
          include: { meter: true },
        });

        const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
          owner,
          actorUserId: params.actor.userId,
          requestId: params.requestId,
          now,
        });
        const feature = evaluateFeatureFromSnapshot(data.metricKey, snapshot);

        if (existingRecord) {
          return {
            meterId: existingRecord.meterId,
            recordId: existingRecord.id,
            action,
            metricKey: data.metricKey,
            category: owner.category,
            idempotentReplay: true,
            consumedUnits: existingRecord.meter.consumedUnits.toString(),
            reservedUnits: existingRecord.meter.reservedUnits.toString(),
            limitUnits: feature.isUnlimited
              ? null
              : (feature.intLimit ?? 0n).toString(),
            isUnlimited: feature.isUnlimited,
            remainingUnits: buildRemainingString(
              existingRecord.meter.consumedUnits,
              existingRecord.meter.reservedUnits,
              feature.isUnlimited,
              feature.intLimit,
            ),
            windowStartIso: existingRecord.meter.windowStart.toISOString(),
            windowEndIso: existingRecord.meter.windowEnd.toISOString(),
          };
        }

        if (
          !feature.allowed ||
          (!feature.isUnlimited && (feature.intLimit ?? 0n) <= 0n)
        ) {
          throw new ConflictError(
            `Usage quota for "${data.metricKey}" is not available or requires configuration on the current subscription.`,
          );
        }

        if (snapshot.inGracePeriod && owner.category === "ENTERPRISE") {
          throw new ConflictError(
            `Usage consumption for "${data.metricKey}" is paused while workspace is in past-due grace period.`,
          );
        }

        const meter = await ensureAndLockUsageMeter(
          tx,
          owner,
          data.metricKey,
          window,
        );

        const nextTotalUsed = meter.consumed_units + meter.reserved_units + units;
        if (!feature.isUnlimited) {
          const cap = feature.intLimit ?? 0n;
          if (nextTotalUsed > cap) {
            const rem =
              cap > meter.consumed_units + meter.reserved_units
                ? cap - meter.consumed_units - meter.reserved_units
                : 0n;
            throw new ConflictError(
              `Monthly quota exceeded for "${data.metricKey}": requested ${units}, remaining ${rem} of ${cap}.`,
            );
          }
        }

        const updatedMeter = await tx.usageMeter.update({
          where: { id: meter.id },
          data:
            action === "CONSUME"
              ? { consumedUnits: meter.consumed_units + units }
              : { reservedUnits: meter.reserved_units + units },
        });

        const record = await tx.usageRecord.create({
          data: {
            meterId: updatedMeter.id,
            subscriptionId: snapshot.subscriptionId,
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            metricKey: data.metricKey,
            action,
            units,
            idempotencyKey: data.idempotencyKey,
            actorUserId: params.actor.userId,
            requestId: params.requestId,
            ...(data.metadata
              ? { metadata: data.metadata as Prisma.InputJsonValue }
              : {}),
          },
        });

        return {
          meterId: updatedMeter.id,
          recordId: record.id,
          action,
          metricKey: data.metricKey,
          category: owner.category,
          idempotentReplay: false,
          consumedUnits: updatedMeter.consumedUnits.toString(),
          reservedUnits: updatedMeter.reservedUnits.toString(),
          limitUnits: feature.isUnlimited
            ? null
            : (feature.intLimit ?? 0n).toString(),
          isUnlimited: feature.isUnlimited,
          remainingUnits: buildRemainingString(
            updatedMeter.consumedUnits,
            updatedMeter.reservedUnits,
            feature.isUnlimited,
            feature.intLimit,
          ),
          windowStartIso: updatedMeter.windowStart.toISOString(),
          windowEndIso: updatedMeter.windowEnd.toISOString(),
        };
      },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError(
        "Concurrent usage quota contention detected; please retry.",
      );
    }
    throw error;
  }
}

export async function consumeUsageQuota(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<UsageMutationResult> {
  return consumeOrReserveUsage("CONSUME", params);
}

export async function reserveUsageQuota(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<UsageMutationResult> {
  return consumeOrReserveUsage("RESERVE", params);
}

async function settleUsageReservation(
  action: "RELEASE" | "COMMIT_RESERVATION",
  params: {
    readonly actor: VerifiedAuthActor;
    readonly input: unknown;
    readonly now?: Date;
    readonly requestId: string;
    readonly prisma?: PrismaClient;
  },
): Promise<UsageMutationResult> {
  const parsed = reservationFinalizeSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid usage reservation settlement payload.",
    );
  }

  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();

  try {
    return await runUsageOwnerTx(
      {
        actor: params.actor,
        category: data.category,
        organizationId: data.organizationId,
        requestId: params.requestId,
        prisma,
      },
      async (tx, owner) => {
        const reserveRecord = await tx.usageRecord.findFirst({
          where:
            owner.ownerType === "USER"
              ? {
                  id: data.reservationId,
                  ownerType: "USER",
                  ownerUserId: owner.ownerUserId,
                  category: owner.category,
                  action: "RESERVE",
                }
              : {
                  id: data.reservationId,
                  ownerType: "ORGANIZATION",
                  ownerOrganizationId: owner.ownerOrganizationId,
                  category: owner.category,
                  action: "RESERVE",
                },
          include: { meter: true },
        });
        if (!reserveRecord) {
          throw new NotFoundError("Usage reservation record was not found.");
        }

        const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
          owner,
          actorUserId: params.actor.userId,
          requestId: params.requestId,
          now,
        });
        const feature = evaluateFeatureFromSnapshot(
          reserveRecord.metricKey,
          snapshot,
        );

        const existingIdem = await tx.usageRecord.findFirst({
          where:
            owner.ownerType === "USER"
              ? {
                  ownerType: "USER",
                  ownerUserId: owner.ownerUserId,
                  category: owner.category,
                  metricKey: reserveRecord.metricKey,
                  action,
                  idempotencyKey: data.idempotencyKey,
                }
              : {
                  ownerType: "ORGANIZATION",
                  ownerOrganizationId: owner.ownerOrganizationId,
                  category: owner.category,
                  metricKey: reserveRecord.metricKey,
                  action,
                  idempotencyKey: data.idempotencyKey,
                },
          include: { meter: true },
        });

        if (existingIdem) {
          return {
            meterId: existingIdem.meterId,
            recordId: existingIdem.id,
            action,
            metricKey: reserveRecord.metricKey,
            category: owner.category,
            idempotentReplay: true,
            consumedUnits: existingIdem.meter.consumedUnits.toString(),
            reservedUnits: existingIdem.meter.reservedUnits.toString(),
            limitUnits: feature.isUnlimited
              ? null
              : (feature.intLimit ?? 0n).toString(),
            isUnlimited: feature.isUnlimited,
            remainingUnits: buildRemainingString(
              existingIdem.meter.consumedUnits,
              existingIdem.meter.reservedUnits,
              feature.isUnlimited,
              feature.intLimit,
            ),
            windowStartIso: existingIdem.meter.windowStart.toISOString(),
            windowEndIso: existingIdem.meter.windowEnd.toISOString(),
          };
        }

        const lockedRows = await tx.$queryRaw<LockedMeterRow[]>`
          SELECT id::text, consumed_units, reserved_units, window_start, window_end
          FROM public.usage_meters
          WHERE id = ${reserveRecord.meterId}::uuid
          FOR UPDATE
        `;
        const meter = lockedRows[0];
        if (!meter) {
          throw new NotFoundError("Usage meter was not found.");
        }

        const priorSettlements = await tx.usageRecord.findMany({
          where: {
            reservationId: reserveRecord.id,
            action: { in: ["RELEASE", "COMMIT_RESERVATION"] },
          },
        });
        const alreadySettled = priorSettlements.reduce(
          (sum, row) => sum + row.units,
          0n,
        );
        const remainingReserved =
          reserveRecord.units > alreadySettled
            ? reserveRecord.units - alreadySettled
            : 0n;

        const requestedUnits =
          data.units !== undefined ? BigInt(data.units) : remainingReserved;
        if (requestedUnits <= 0n || requestedUnits > remainingReserved) {
          throw new ConflictError(
            `Reservation has insufficient unsettled units (requested: ${requestedUnits}, available: ${remainingReserved}).`,
          );
        }

        const nextReserved =
          meter.reserved_units >= requestedUnits
            ? meter.reserved_units - requestedUnits
            : 0n;
        const nextConsumed =
          action === "COMMIT_RESERVATION"
            ? meter.consumed_units + requestedUnits
            : meter.consumed_units;

        const updatedMeter = await tx.usageMeter.update({
          where: { id: meter.id },
          data: {
            reservedUnits: nextReserved,
            consumedUnits: nextConsumed,
          },
        });

        const record = await tx.usageRecord.create({
          data: {
            meterId: updatedMeter.id,
            subscriptionId: reserveRecord.subscriptionId,
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            category: owner.category,
            metricKey: reserveRecord.metricKey,
            action,
            units: requestedUnits,
            reservationId: reserveRecord.id,
            idempotencyKey: data.idempotencyKey,
            actorUserId: params.actor.userId,
            requestId: params.requestId,
            ...(data.metadata
              ? { metadata: data.metadata as Prisma.InputJsonValue }
              : {}),
          },
        });

        return {
          meterId: updatedMeter.id,
          recordId: record.id,
          action,
          metricKey: reserveRecord.metricKey,
          category: owner.category,
          idempotentReplay: false,
          consumedUnits: updatedMeter.consumedUnits.toString(),
          reservedUnits: updatedMeter.reservedUnits.toString(),
          limitUnits: feature.isUnlimited
            ? null
            : (feature.intLimit ?? 0n).toString(),
          isUnlimited: feature.isUnlimited,
          remainingUnits: buildRemainingString(
            updatedMeter.consumedUnits,
            updatedMeter.reservedUnits,
            feature.isUnlimited,
            feature.intLimit,
          ),
          windowStartIso: updatedMeter.windowStart.toISOString(),
          windowEndIso: updatedMeter.windowEnd.toISOString(),
        };
      },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError(
        "Concurrent usage reservation settlement contention; please retry.",
      );
    }
    throw error;
  }
}

export async function releaseUsageReservation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<UsageMutationResult> {
  return settleUsageReservation("RELEASE", params);
}

export async function commitUsageReservation(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}): Promise<UsageMutationResult> {
  return settleUsageReservation("COMMIT_RESERVATION", params);
}

export async function getUsageSummaryForOwner(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly metricKey: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const now = params.now ?? new Date();
  const window = getMonthlyUsageWindowUtc(now);

  return runUsageOwnerTx(
    {
      actor: params.actor,
      category: params.category,
      organizationId: params.organizationId,
      requestId: params.requestId,
      prisma,
    },
    async (tx, owner) => {
      const snapshot = await resolveEffectiveEntitlementsInTx(tx, {
        owner,
        actorUserId: params.actor.userId,
        requestId: params.requestId,
        now,
      });
      const feature = evaluateFeatureFromSnapshot(params.metricKey, snapshot);

      const meter = await tx.usageMeter.findFirst({
        where:
          owner.ownerType === "USER"
            ? {
                ownerType: "USER",
                ownerUserId: owner.ownerUserId,
                category: owner.category,
                metricKey: params.metricKey,
                windowStart: window.windowStart,
              }
            : {
                ownerType: "ORGANIZATION",
                ownerOrganizationId: owner.ownerOrganizationId,
                category: "ENTERPRISE",
                metricKey: params.metricKey,
                windowStart: window.windowStart,
              },
        include: {
          records: {
            orderBy: { occurredAt: "desc" },
            take: 25,
          },
        },
      });

      const consumed = meter?.consumedUnits ?? 0n;
      const reserved = meter?.reservedUnits ?? 0n;

      return {
        category: owner.category,
        ownerType: owner.ownerType,
        metricKey: params.metricKey,
        planCode: snapshot.planCode,
        effectiveStatus: snapshot.effectiveStatus,
        windowStartIso: window.windowStart.toISOString(),
        windowEndIso: window.windowEnd.toISOString(),
        windowDisplayDhaka: window.displayDhaka,
        consumedUnits: consumed.toString(),
        reservedUnits: reserved.toString(),
        limitUnits: feature.isUnlimited
          ? null
          : (feature.intLimit ?? 0n).toString(),
        isUnlimited: feature.isUnlimited,
        allowed: feature.allowed,
        remainingUnits: buildRemainingString(
          consumed,
          reserved,
          feature.isUnlimited,
          feature.intLimit,
        ),
        history: (meter?.records ?? []).map((r) => ({
          id: r.id,
          action: r.action,
          units: r.units.toString(),
          reservationId: r.reservationId,
          idempotencyKey: r.idempotencyKey,
          occurredAtIso: r.occurredAt.toISOString(),
        })),
      };
    },
  );
}

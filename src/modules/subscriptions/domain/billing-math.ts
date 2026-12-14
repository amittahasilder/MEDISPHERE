import { formatDhakaDateTime } from "@/lib/time";
import { ConflictError, ValidationError } from "@/platform/errors";
import { bdtFromPaisa, prorateBdt } from "@/platform/money";
import type {
  BillingInterval,
  PlanTierCode,
  SubscriptionCategory,
  SubscriptionStatus,
} from "./catalog";

/**
 * MediSphere Calendar-Aware UTC Billing Math, Proration & Lifecycle State Machine.
 *
 * Standards:
 * - All period timestamps are stored strictly in UTC (`Date` / `TIMESTAMPTZ`).
 * - Operational display uses `Asia/Dhaka` (`formatDhakaDateTime`).
 * - Month-end anchoring preserves original `billingAnchorDay` (1..31) across
 *   short months and leap years (e.g., Jan 31 -> Feb 28/29 -> Mar 31).
 * - Monetary arithmetic uses exact `BigInt` paisa with `HALF_EVEN` integer rounding.
 */

export function isUtcLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInUtcMonth(year: number, monthIndexZeroBased: number): number {
  return new Date(Date.UTC(year, monthIndexZeroBased + 1, 0)).getUTCDate();
}

/**
 * Adds `monthsToAdd` calendar months in UTC while anchoring to `anchorDay` (`1..31`),
 * clamping to the last valid day of shorter target months (handling Feb 28/29 leap years).
 */
export function addCalendarMonthsUtc(
  startDate: Date,
  monthsToAdd: number,
  anchorDay: number = startDate.getUTCDate(),
): Date {
  if (!Number.isInteger(monthsToAdd) || monthsToAdd < 0) {
    throw new ValidationError("monthsToAdd must be a non-negative integer.");
  }
  if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) {
    throw new ValidationError("billingAnchorDay must be between 1 and 31.");
  }

  const startYear = startDate.getUTCFullYear();
  const startMonth = startDate.getUTCMonth();
  const totalMonths = startMonth + monthsToAdd;
  const targetYear = startYear + Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;

  const maxDayInTargetMonth = getDaysInUtcMonth(targetYear, targetMonth);
  const clampedDay = Math.min(anchorDay, maxDayInTargetMonth);

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      startDate.getUTCHours(),
      startDate.getUTCMinutes(),
      startDate.getUTCSeconds(),
      startDate.getUTCMilliseconds(),
    ),
  );
}

export function addCalendarYearsUtc(
  startDate: Date,
  yearsToAdd: number,
  anchorDay: number = startDate.getUTCDate(),
): Date {
  if (!Number.isInteger(yearsToAdd) || yearsToAdd < 0) {
    throw new ValidationError("yearsToAdd must be a non-negative integer.");
  }
  return addCalendarMonthsUtc(startDate, yearsToAdd * 12, anchorDay);
}

export function computeBillingPeriodEndUtc(
  periodStart: Date,
  interval: BillingInterval,
  anchorDay: number = periodStart.getUTCDate(),
): Date {
  return interval === "ANNUAL"
    ? addCalendarYearsUtc(periodStart, 1, anchorDay)
    : addCalendarMonthsUtc(periodStart, 1, anchorDay);
}

export function addDaysUtc(startDate: Date, days: number): Date {
  if (!Number.isInteger(days) || days < 0) {
    throw new ValidationError("days must be a non-negative integer.");
  }
  return new Date(startDate.getTime() + days * 24 * 60 * 60 * 1000);
}

export function formatBillingPeriodForDhaka(
  periodStart: Date,
  periodEnd: Date,
): { readonly startDhaka: string; readonly endDhaka: string } {
  return {
    startDhaka: formatDhakaDateTime(periodStart),
    endDhaka: formatDhakaDateTime(periodEnd),
  };
}

const TIER_RANK_BY_CATEGORY: Readonly<
  Record<SubscriptionCategory, Readonly<Partial<Record<PlanTierCode, number>>>>
> = Object.freeze({
  PATIENT: Object.freeze({ FREE: 0, PLUS: 1, PREMIUM_FAMILY: 2 }),
  DOCTOR: Object.freeze({ FREE: 0, PRO: 1, ELITE: 2 }),
  ENTERPRISE: Object.freeze({ STARTER: 1, BUSINESS: 2, ENTERPRISE: 3 }),
});

export function getPlanTierRank(
  category: SubscriptionCategory,
  tierCode: PlanTierCode,
): number {
  const rank = TIER_RANK_BY_CATEGORY[category][tierCode];
  if (rank === undefined) {
    throw new ValidationError(
      `Plan tier "${tierCode}" does not belong to category "${category}".`,
    );
  }
  return rank;
}

export interface UpgradeProrationPreview {
  readonly currentPeriodStartIso: string;
  readonly currentPeriodEndIso: string;
  readonly effectiveAtIso: string;
  readonly totalPeriodSeconds: string;
  readonly remainingSeconds: string;
  readonly currentPlanAmountMinor: string;
  readonly targetPlanAmountMinor: string;
  readonly unusedCreditMinor: string;
  readonly targetRemainingChargeMinor: string;
  readonly netDueNowMinor: string;
  readonly roundingMode: "HALF_EVEN";
}

/**
 * Computes exact integer BDT paisa proration for a mid-cycle upgrade using `HALF_EVEN`
 * integer rounding over exact UTC period seconds. Never uses floating-point arithmetic.
 */
export function calculateUpgradeProrationPreview(params: {
  readonly currentPeriodStart: Date;
  readonly currentPeriodEnd: Date;
  readonly effectiveAt: Date;
  readonly currentPeriodAmountMinor: bigint;
  readonly targetPeriodAmountMinor: bigint;
}): UpgradeProrationPreview {
  const startSec = BigInt(Math.floor(params.currentPeriodStart.getTime() / 1000));
  const endSec = BigInt(Math.floor(params.currentPeriodEnd.getTime() / 1000));
  const nowSec = BigInt(Math.floor(params.effectiveAt.getTime() / 1000));

  const totalPeriodSeconds = endSec - startSec;
  if (totalPeriodSeconds <= 0n) {
    throw new ValidationError(
      "Billing period duration must be strictly positive for proration.",
    );
  }

  const rawRemaining = endSec - nowSec;
  const remainingSeconds =
    rawRemaining < 0n
      ? 0n
      : rawRemaining > totalPeriodSeconds
        ? totalPeriodSeconds
        : rawRemaining;

  const unusedCredit = prorateBdt(
    bdtFromPaisa(params.currentPeriodAmountMinor),
    remainingSeconds,
    totalPeriodSeconds,
    "HALF_EVEN",
  );

  const targetCharge = prorateBdt(
    bdtFromPaisa(params.targetPeriodAmountMinor),
    remainingSeconds,
    totalPeriodSeconds,
    "HALF_EVEN",
  );

  const netDueNow =
    targetCharge.paisa > unusedCredit.paisa
      ? targetCharge.paisa - unusedCredit.paisa
      : 0n;

  return Object.freeze({
    currentPeriodStartIso: params.currentPeriodStart.toISOString(),
    currentPeriodEndIso: params.currentPeriodEnd.toISOString(),
    effectiveAtIso: params.effectiveAt.toISOString(),
    totalPeriodSeconds: totalPeriodSeconds.toString(),
    remainingSeconds: remainingSeconds.toString(),
    currentPlanAmountMinor: params.currentPeriodAmountMinor.toString(),
    targetPlanAmountMinor: params.targetPeriodAmountMinor.toString(),
    unusedCreditMinor: unusedCredit.paisa.toString(),
    targetRemainingChargeMinor: targetCharge.paisa.toString(),
    netDueNowMinor: netDueNow.toString(),
    roundingMode: "HALF_EVEN",
  });
}

export const ALLOWED_SUBSCRIPTION_TRANSITIONS: Readonly<
  Record<SubscriptionStatus, readonly SubscriptionStatus[]>
> = Object.freeze({
  INCOMPLETE: Object.freeze(["ACTIVE", "EXPIRED", "CANCELED"] as const),
  TRIALING: Object.freeze(["ACTIVE", "PAST_DUE", "EXPIRED", "CANCELED"] as const),
  ACTIVE: Object.freeze(["PAST_DUE", "EXPIRED", "CANCELED"] as const),
  PAST_DUE: Object.freeze(["ACTIVE", "EXPIRED", "CANCELED"] as const),
  EXPIRED: Object.freeze(["INCOMPLETE", "ACTIVE"] as const),
  CANCELED: Object.freeze(["INCOMPLETE", "ACTIVE"] as const),
});

export function assertValidSubscriptionTransition(
  fromStatus: SubscriptionStatus,
  toStatus: SubscriptionStatus,
): void {
  const allowed = ALLOWED_SUBSCRIPTION_TRANSITIONS[fromStatus];
  if (!allowed.includes(toStatus)) {
    throw new ConflictError(
      `Invalid subscription state transition from "${fromStatus}" to "${toStatus}".`,
    );
  }
}

export interface InlineSubscriptionEvaluation {
  readonly statusChanged: boolean;
  readonly effectiveStatus: SubscriptionStatus;
  readonly effectiveTierCode: PlanTierCode | null;
  readonly freeFallbackActive: boolean;
  readonly restrictedWorkspaceRecoveryMode: boolean;
}

/**
 * Evaluates subscription expiration, trial end, grace-period expiry, and scheduled
 * period-end cancellation inline without requiring a background cron job.
 *
 * - Individual `PATIENT` / `DOCTOR` expired/canceled/incomplete -> Free tier fallback (`FREE`), ZERO paid entitlements.
 * - `ENTERPRISE` expired/canceled -> `restrictedWorkspaceRecoveryMode: true` (customer data preserved; paid org features gated).
 */
export function evaluateInlineSubscriptionStatus(params: {
  readonly category: SubscriptionCategory;
  readonly tierCode: PlanTierCode;
  readonly status: SubscriptionStatus;
  readonly currentPeriodEnd: Date;
  readonly trialEndsAt: Date | null;
  readonly gracePeriodEndsAt: Date | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly now?: Date;
}): InlineSubscriptionEvaluation {
  const now = params.now ?? new Date();
  let effectiveStatus = params.status;

  if (
    effectiveStatus === "TRIALING" &&
    params.trialEndsAt !== null &&
    params.trialEndsAt.getTime() <= now.getTime()
  ) {
    effectiveStatus = "EXPIRED";
  } else if (
    effectiveStatus === "ACTIVE" &&
    params.currentPeriodEnd.getTime() <= now.getTime()
  ) {
    effectiveStatus = params.cancelAtPeriodEnd ? "CANCELED" : "EXPIRED";
  } else if (
    effectiveStatus === "PAST_DUE" &&
    params.gracePeriodEndsAt !== null &&
    params.gracePeriodEndsAt.getTime() <= now.getTime()
  ) {
    effectiveStatus = "EXPIRED";
  }

  const isEntitled =
    effectiveStatus === "TRIALING" || effectiveStatus === "ACTIVE";
  const isIndividual =
    params.category === "PATIENT" || params.category === "DOCTOR";

  return Object.freeze({
    statusChanged: effectiveStatus !== params.status,
    effectiveStatus,
    effectiveTierCode: isEntitled
      ? params.tierCode
      : isIndividual
        ? "FREE"
        : null,
    freeFallbackActive: !isEntitled && isIndividual,
    restrictedWorkspaceRecoveryMode: !isEntitled && !isIndividual,
  });
}

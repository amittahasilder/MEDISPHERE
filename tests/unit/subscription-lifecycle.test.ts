import { describe, expect, it } from "vitest";
import {
  addCalendarMonthsUtc,
  addCalendarYearsUtc,
  assertValidSubscriptionTransition,
  calculateUpgradeProrationPreview,
  evaluateInlineSubscriptionStatus,
  getPlanTierRank,
} from "@/modules/subscriptions";
import { ConflictError, ValidationError } from "@/platform/errors";

describe("STEP 06B Calendar Billing Math, Proration & Lifecycle State Machine Units", () => {
  it("preserves month-end billing anchors across short months and leap years in UTC", () => {
    // Non-leap year: Jan 31 -> Feb 28 -> Mar 31 (no permanent anchor drift)
    const jan31 = new Date("2026-01-31T08:15:00.000Z");
    const feb28 = addCalendarMonthsUtc(jan31, 1, 31);
    expect(feb28.toISOString()).toBe("2026-02-28T08:15:00.000Z");

    const mar31 = addCalendarMonthsUtc(feb28, 1, 31);
    expect(mar31.toISOString()).toBe("2026-03-31T08:15:00.000Z");

    // Leap year: Jan 31, 2024 -> Feb 29, 2024; Feb 29 + 1 year -> Feb 28, 2025; +4 years -> Feb 29, 2028
    const jan31Leap = new Date("2024-01-31T00:00:00.000Z");
    const feb29 = addCalendarMonthsUtc(jan31Leap, 1, 31);
    expect(feb29.toISOString()).toBe("2024-02-29T00:00:00.000Z");

    expect(addCalendarYearsUtc(feb29, 1, 29).toISOString()).toBe(
      "2025-02-28T00:00:00.000Z",
    );
    expect(addCalendarYearsUtc(feb29, 4, 29).toISOString()).toBe(
      "2028-02-29T00:00:00.000Z",
    );
  });

  it("computes deterministic BigInt BDT paisa proration with HALF_EVEN rounding", () => {
    const start = new Date("2026-06-01T00:00:00.000Z");
    const end = new Date("2026-07-01T00:00:00.000Z"); // 30 days
    const mid = new Date("2026-06-16T00:00:00.000Z"); // Exact 50% remaining

    const preview = calculateUpgradeProrationPreview({
      currentPeriodStart: start,
      currentPeriodEnd: end,
      effectiveAt: mid,
      currentPeriodAmountMinor: 29_900n, // Patient Plus (BDT 299)
      targetPeriodAmountMinor: 59_900n, // Patient Premium Family (BDT 599)
    });

    // 50% of 29,900 = 14,950 paisa credit; 50% of 59,900 = 29,950 charge -> net 15,000 paisa (BDT 150.00)
    expect(preview.unusedCreditMinor).toBe("14950");
    expect(preview.targetRemainingChargeMinor).toBe("29950");
    expect(preview.netDueNowMinor).toBe("15000");
    expect(preview.roundingMode).toBe("HALF_EVEN");
  });

  it("enforces state transitions and category-scoped tier ranks", () => {
    expect(() =>
      assertValidSubscriptionTransition("INCOMPLETE", "ACTIVE"),
    ).not.toThrow();
    expect(() =>
      assertValidSubscriptionTransition("TRIALING", "EXPIRED"),
    ).not.toThrow();
    expect(() =>
      assertValidSubscriptionTransition("EXPIRED", "TRIALING"),
    ).toThrow(ConflictError);

    expect(getPlanTierRank("PATIENT", "FREE")).toBe(0);
    expect(getPlanTierRank("PATIENT", "PLUS")).toBe(1);
    expect(getPlanTierRank("PATIENT", "PREMIUM_FAMILY")).toBe(2);
    expect(() => getPlanTierRank("PATIENT", "PRO")).toThrow(ValidationError);
    expect(() => getPlanTierRank("DOCTOR", "BUSINESS")).toThrow(ValidationError);
  });

  it("resolves inline expiration, scheduled cancel, and individual vs enterprise fallback without background jobs", () => {
    const pastDate = new Date("2026-05-01T00:00:00.000Z");
    const now = new Date("2026-06-01T00:00:00.000Z");

    const expiredTrial = evaluateInlineSubscriptionStatus({
      category: "PATIENT",
      tierCode: "PLUS",
      status: "TRIALING",
      currentPeriodEnd: pastDate,
      trialEndsAt: pastDate,
      gracePeriodEndsAt: null,
      cancelAtPeriodEnd: false,
      now,
    });
    expect(expiredTrial.statusChanged).toBe(true);
    expect(expiredTrial.effectiveStatus).toBe("EXPIRED");
    expect(expiredTrial.effectiveTierCode).toBe("FREE");
    expect(expiredTrial.freeFallbackActive).toBe(true);
    expect(expiredTrial.restrictedWorkspaceRecoveryMode).toBe(false);

    const expiredEnterprise = evaluateInlineSubscriptionStatus({
      category: "ENTERPRISE",
      tierCode: "BUSINESS",
      status: "PAST_DUE",
      currentPeriodEnd: pastDate,
      trialEndsAt: null,
      gracePeriodEndsAt: pastDate,
      cancelAtPeriodEnd: false,
      now,
    });
    expect(expiredEnterprise.statusChanged).toBe(true);
    expect(expiredEnterprise.effectiveStatus).toBe("EXPIRED");
    expect(expiredEnterprise.effectiveTierCode).toBeNull();
    expect(expiredEnterprise.freeFallbackActive).toBe(false);
    expect(expiredEnterprise.restrictedWorkspaceRecoveryMode).toBe(true);
  });
});

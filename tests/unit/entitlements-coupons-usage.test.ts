import { describe, expect, it } from "vitest";
import {
  ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
  DEV_QUOTA_DEFAULTS,
  DEV_SUBSCRIPTION_CATALOG,
  NON_PURCHASABLE_PRIVILEGES,
  calculateCouponDiscount,
  evaluateSubscriptionCapability,
  getMonthlyUsageWindowUtc,
  normalizeCouponCode,
} from "@/modules/subscriptions";
import { ValidationError } from "@/platform/errors";

describe("STEP 06C unit invariants: configurable quotas, coupon math, safety floor & usage windows", () => {
  it("aligns configurable development quotas across all 9 plans and never defaults ENTERPRISE custom limits to unlimited", () => {
    expect(DEV_QUOTA_DEFAULTS.patientAiMonthly).toEqual({
      FREE: 10n,
      PLUS: 100n,
      PREMIUM_FAMILY: 500n,
    });
    expect(DEV_QUOTA_DEFAULTS.doctorAiMonthly).toEqual({
      FREE: 0n,
      PRO: 100n,
      ELITE: 500n,
    });
    expect(DEV_QUOTA_DEFAULTS.enterpriseStaffSeats).toEqual({
      STARTER: 5n,
      BUSINESS: 25n,
    });
    expect(DEV_QUOTA_DEFAULTS.enterpriseBranches).toEqual({
      STARTER: 1n,
      BUSINESS: 5n,
    });

    const enterpriseCustom = DEV_SUBSCRIPTION_CATALOG.find(
      (p) => p.code === "ENTERPRISE_ENTERPRISE",
    );
    expect(enterpriseCustom).toBeDefined();
    const seatDef = enterpriseCustom?.featureDefinitions.find(
      (f) => f.featureKey === "ORG_STAFF_SEAT_LIMIT",
    );
    const branchDef = enterpriseCustom?.featureDefinitions.find(
      (f) => f.featureKey === "ORG_BRANCH_LIMIT",
    );
    const aiDef = enterpriseCustom?.featureDefinitions.find(
      (f) => f.featureKey === "AI_USAGE_QUOTA",
    );

    expect(seatDef?.requiresContractConfig).toBe(true);
    expect(seatDef?.valueType).not.toBe("UNLIMITED");
    expect(branchDef?.requiresContractConfig).toBe(true);
    expect(branchDef?.valueType).not.toBe("UNLIMITED");
    expect(aiDef?.requiresContractConfig).toBe(true);

    // Pure evaluator fails closed for unconfigured contract-configurable enterprise keys
    expect(
      evaluateSubscriptionCapability("ORG_STAFF_SEAT_LIMIT", {
        category: "ENTERPRISE",
        tier: "ENTERPRISE",
        status: "ACTIVE",
      }).allowed,
    ).toBe(false);
  });

  it("enforces safety floor and non-purchasable clinical privilege separation", () => {
    for (const safety of ALWAYS_ALLOWED_SAFETY_CAPABILITIES) {
      expect(
        evaluateSubscriptionCapability(safety, {
          category: "ENTERPRISE",
          tier: "STARTER",
          status: "CANCELED",
        }).allowed,
      ).toBe(true);
    }

    for (const priv of NON_PURCHASABLE_PRIVILEGES) {
      expect(
        evaluateSubscriptionCapability(priv, {
          category: "DOCTOR",
          tier: "ELITE",
          status: "ACTIVE",
        }).allowed,
      ).toBe(false);
    }
  });

  it("computes deterministic HALF_EVEN integer basis-point and fixed BDT coupon discounts", () => {
    expect(normalizeCouponCode("  medi_2026  ")).toBe("MEDI_2026");
    expect(() => normalizeCouponCode("  a ")).toThrow(ValidationError);

    // 15% of 999.00 BDT (99900 paisa) = 14985 paisa -> final 84915 paisa
    const pct = calculateCouponDiscount({
      discountType: "PERCENTAGE_BPS",
      discountBps: 1_500,
      discountMinor: null,
      maxDiscountMinor: null,
      pricingMode: "FIXED",
      originalAmountMinor: 99_900n,
    });
    expect(pct.discountAmountMinor).toBe(14_985n);
    expect(pct.finalAmountMinor).toBe(84_915n);
    expect(pct.roundingMode).toBe("HALF_EVEN");

    // Percentage capped by maxDiscountMinor
    const capped = calculateCouponDiscount({
      discountType: "PERCENTAGE_BPS",
      discountBps: 5_000,
      discountMinor: null,
      maxDiscountMinor: 20_000n,
      pricingMode: "FIXED",
      originalAmountMinor: 99_900n,
    });
    expect(capped.discountAmountMinor).toBe(20_000n);
    expect(capped.finalAmountMinor).toBe(79_900n);

    // Fixed discount exceeding charge clamps to 0 for FIXED pricing
    const clampedFixed = calculateCouponDiscount({
      discountType: "FIXED_BDT_MINOR",
      discountBps: null,
      discountMinor: 50_000n,
      maxDiscountMinor: null,
      pricingMode: "FIXED",
      originalAmountMinor: 29_900n,
    });
    expect(clampedFixed.discountAmountMinor).toBe(29_900n);
    expect(clampedFixed.finalAmountMinor).toBe(0n);

    // FREE plans reject coupons
    expect(() =>
      calculateCouponDiscount({
        discountType: "FIXED_BDT_MINOR",
        discountBps: null,
        discountMinor: 1_000n,
        maxDiscountMinor: null,
        pricingMode: "FREE",
        originalAmountMinor: 0n,
      }),
    ).toThrow(ValidationError);

    // CUSTOM_QUOTE never permitted to become 0 via coupon processing
    expect(() =>
      calculateCouponDiscount({
        discountType: "PERCENTAGE_BPS",
        discountBps: 10_000,
        discountMinor: null,
        maxDiscountMinor: null,
        pricingMode: "CUSTOM_QUOTE",
        originalAmountMinor: 5_000_000n,
      }),
    ).toThrow(ValidationError);

    // Partial discount on CUSTOM_QUOTE keeping final > 0 is allowed
    const customPartial = calculateCouponDiscount({
      discountType: "FIXED_BDT_MINOR",
      discountBps: null,
      discountMinor: 500_000n,
      maxDiscountMinor: null,
      pricingMode: "CUSTOM_QUOTE",
      originalAmountMinor: 5_000_000n,
    });
    expect(customPartial.finalAmountMinor).toBe(4_500_000n);
  });

  it("computes UTC calendar-month usage reset windows cleanly across leap years", () => {
    const janWindow = getMonthlyUsageWindowUtc(new Date("2026-01-31T23:59:59.000Z"));
    expect(janWindow.windowStart.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(janWindow.windowEnd.toISOString()).toBe("2026-02-01T00:00:00.000Z");

    const leapFeb = getMonthlyUsageWindowUtc(new Date("2028-02-29T12:00:00.000Z"));
    expect(leapFeb.windowStart.toISOString()).toBe("2028-02-01T00:00:00.000Z");
    expect(leapFeb.windowEnd.toISOString()).toBe("2028-03-01T00:00:00.000Z");
  });
});

import { describe, expect, it } from "vitest";
import {
  MockSandboxPaymentAdapter,
  assertLiveProvidersDisabled,
  assertSandboxPaymentsPermitted,
  assertValidDoubleEntryJournalDraft,
  computeBillingPayloadHash,
  computeSubscriptionInvoiceBreakdown,
  deriveInvoiceRefundState,
} from "@/modules/billing";
import { parseServerEnv } from "@/platform/config/env";
import { AuthorizationError, ConflictError, ValidationError } from "@/platform/errors";
import { bdtFromPaisa } from "@/platform/money";

describe("STEP 06D unit invariants: server invoices, double-entry ledger, idempotency hash & sandbox kill switches", () => {
  it("computes server-side subscription, proration, and coupon invoice breakdowns deterministically", () => {
    const start = new Date("2026-12-01T00:00:00.000Z");
    const end = new Date("2027-01-01T00:00:00.000Z");

    const upgrade = computeSubscriptionInvoiceBreakdown({
      planDisplayName: "Doctor Elite",
      planCode: "DOCTOR_ELITE",
      planPriceId: "price-elite-1",
      pricingMode: "FIXED",
      unitAmountMinor: 199_900n,
      customAgreedAmountMinor: null,
      customAgreementRef: null,
      periodStart: start,
      periodEnd: end,
      upgradeProration: {
        currentPlanDisplayName: "Doctor Pro",
        unusedCreditMinor: 49_950n,
        targetRemainingChargeMinor: 99_950n,
      },
      couponDiscount: {
        redemptionId: "red-1",
        couponCode: "ELITE10",
        discountAmountMinor: 5_000n,
      },
    });

    expect(upgrade.subtotalMinor).toBe(50_000n);
    expect(upgrade.prorationNetMinor).toBe(50_000n);
    expect(upgrade.discountTotalMinor).toBe(5_000n);
    expect(upgrade.totalPayableMinor).toBe(45_000n);
    expect(upgrade.lines.map((l) => l.itemType)).toEqual([
      "PRORATION_CHARGE",
      "PRORATION_CREDIT",
      "COUPON_DISCOUNT",
    ]);

    expect(deriveInvoiceRefundState(45_000n, 0n)).toBe("NONE");
    expect(deriveInvoiceRefundState(45_000n, 20_000n)).toBe("PARTIALLY_REFUNDED");
    expect(deriveInvoiceRefundState(45_000n, 45_000n)).toBe("FULLY_REFUNDED");

    // CUSTOM_QUOTE never permitted to reach 0 payable via coupons or missing agreement
    expect(() =>
      computeSubscriptionInvoiceBreakdown({
        planDisplayName: "Enterprise Custom",
        planCode: "ENTERPRISE_ENTERPRISE",
        planPriceId: "price-ent",
        pricingMode: "CUSTOM_QUOTE",
        unitAmountMinor: null,
        customAgreedAmountMinor: 500_000n,
        customAgreementRef: "HOSP-AGREE-1",
        periodStart: start,
        periodEnd: end,
        couponDiscount: {
          redemptionId: "red-zero",
          couponCode: "ZERO",
          discountAmountMinor: 500_000n,
        },
      }),
    ).toThrow(ValidationError);
  });

  it("enforces double-entry balance and strict 5-stream accounting isolation", () => {
    expect(() =>
      assertValidDoubleEntryJournalDraft({
        stream: "PLATFORM_SUBSCRIPTION",
        entries: [
          {
            accountCode: "ASSET_GATEWAY_CLEARING",
            direction: "DEBIT",
            amountMinor: 99_900n,
          },
          {
            accountCode: "REVENUE_PLATFORM_SUBSCRIPTION",
            direction: "CREDIT",
            amountMinor: 99_900n,
          },
        ],
      }),
    ).not.toThrow();

    // Unbalanced rejected
    expect(() =>
      assertValidDoubleEntryJournalDraft({
        stream: "PLATFORM_SUBSCRIPTION",
        entries: [
          {
            accountCode: "ASSET_GATEWAY_CLEARING",
            direction: "DEBIT",
            amountMinor: 99_900n,
          },
          {
            accountCode: "REVENUE_PLATFORM_SUBSCRIPTION",
            direction: "CREDIT",
            amountMinor: 99_000n,
          },
        ],
      }),
    ).toThrow(ValidationError);

    // Negative / zero entries rejected
    expect(() =>
      assertValidDoubleEntryJournalDraft({
        stream: "PLATFORM_SUBSCRIPTION",
        entries: [
          {
            accountCode: "ASSET_GATEWAY_CLEARING",
            direction: "DEBIT",
            amountMinor: 0n,
          },
          {
            accountCode: "REVENUE_PLATFORM_SUBSCRIPTION",
            direction: "CREDIT",
            amountMinor: 0n,
          },
        ],
      }),
    ).toThrow(ValidationError);

    // Consultation gross funds prohibited from platform subscription revenue
    expect(() =>
      assertValidDoubleEntryJournalDraft({
        stream: "CONSULTATION_FEE",
        entries: [
          {
            accountCode: "ASSET_GATEWAY_CLEARING",
            direction: "DEBIT",
            amountMinor: 100_000n,
          },
          {
            accountCode: "REVENUE_PLATFORM_SUBSCRIPTION",
            direction: "CREDIT",
            amountMinor: 100_000n,
          },
        ],
      }),
    ).toThrow(AuthorizationError);
  });

  it("blocks MockSandboxPaymentAdapter fail-closed by default, in production, and when LIVE_PAYMENTS_ENABLED is active", async () => {
    const defaultEnv = parseServerEnv({});
    expect(() => assertSandboxPaymentsPermitted(defaultEnv)).toThrow(
      AuthorizationError,
    );
    expect(() => assertLiveProvidersDisabled(defaultEnv)).toThrow(
      AuthorizationError,
    );

    const prodEnv = parseServerEnv({
      NODE_ENV: "production",
      APP_ENV: "production",
    });
    expect(() => new MockSandboxPaymentAdapter({ env: prodEnv })).toThrow(
      AuthorizationError,
    );

    expect(() =>
      parseServerEnv({
        NODE_ENV: "production",
        APP_ENV: "production",
        SANDBOX_PAYMENTS_ENABLED: "true",
      }),
    ).toThrow();

    expect(() =>
      parseServerEnv({
        SANDBOX_PAYMENTS_ENABLED: "true",
        LIVE_PAYMENTS_ENABLED: "true",
        BKASH_LIVE_ENABLED: "true",
        DATABASE_URL: "postgresql://synthetic_user:unconfigured@127.0.0.1:5432/db",
        BKASH_BASE_URL: "https://sandbox.example.com",
        BKASH_APP_KEY: "k",
        BKASH_APP_SECRET: "s",
        BKASH_USERNAME: "u",
        BKASH_PASSWORD: "p",
        BKASH_WEBHOOK_SECRET: "w",
      }),
    ).toThrow();

    const liveEnv = parseServerEnv({
      LIVE_PAYMENTS_ENABLED: "true",
      BKASH_LIVE_ENABLED: "true",
      DATABASE_URL: "postgresql://synthetic_user:unconfigured@127.0.0.1:5432/db",
      BKASH_BASE_URL: "https://sandbox.example.com",
      BKASH_APP_KEY: "k",
      BKASH_APP_SECRET: "s",
      BKASH_USERNAME: "u",
      BKASH_PASSWORD: "p",
      BKASH_WEBHOOK_SECRET: "w",
    });
    expect(() => assertSandboxPaymentsPermitted(liveEnv)).toThrow(ConflictError);

    // Valid non-production sandbox adapter signs & verifies events and marks isSimulated=true
    const devSandboxEnv = parseServerEnv({
      SANDBOX_PAYMENTS_ENABLED: "true",
      AUTH_SECRET: "a".repeat(32),
    });
    const adapter = new MockSandboxPaymentAdapter({ env: devSandboxEnv });
    const checkout = await adapter.createCheckout({
      idempotencyKey: "chk-1",
      referenceId: "MS-INV-1",
      amount: bdtFromPaisa(29_900n),
      description: "Test checkout",
      returnUrl: "http://localhost:3000/ok",
      cancelUrl: "http://localhost:3000/cancel",
    });
    expect(checkout.isSimulated).toBe(true);
    expect(checkout.provider).toBe("MOCK_SANDBOX");

    const sig = adapter.signSyntheticEvent("tx:1:SUCCEEDED");
    expect(
      await adapter.verifyWebhookSignature("tx:1:SUCCEEDED", {
        "x-medisphere-sandbox-signature": sig,
      }),
    ).toBe(true);
    expect(
      await adapter.verifyWebhookSignature("tx:1:TAMPERED", {
        "x-medisphere-sandbox-signature": sig,
      }),
    ).toBe(false);
  });

  it("produces canonical order-independent SHA-256 hashes for billing idempotency conflict detection", () => {
    const h1 = computeBillingPayloadHash({ b: 2n, a: "x" });
    const h2 = computeBillingPayloadHash({ a: "x", b: 2n });
    const h3 = computeBillingPayloadHash({ a: "x", b: 3n });
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});

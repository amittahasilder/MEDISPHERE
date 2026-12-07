import { describe, expect, it } from "vitest";
import {
  addBdt,
  allocateBdt,
  applyBasisPoints,
  assertBalancedLedgerJournal,
  bdtFromMajorString,
  bdtFromPaisa,
  calculatePercentageDiscount,
  compareBdt,
  formatBdt,
  multiplyBdt,
  negateBdt,
  prorateBdt,
  subtractBdt,
  sumBdt,
} from "@/platform/money";

describe("BDT minor-unit (paisa) currency utilities", () => {
  it("constructs exact paisa amounts and rejects floating-point inputs", () => {
    expect(bdtFromPaisa(149_950n).paisa).toBe(149_950n);
    expect(bdtFromPaisa(29_900).paisa).toBe(29_900n);
    expect(() => bdtFromPaisa(12.5)).toThrow(RangeError);
    expect(() => bdtFromPaisa(Number.NaN)).toThrow(RangeError);
    expect(() => bdtFromPaisa(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("parses major BDT strings without floating-point precision loss", () => {
    expect(bdtFromMajorString("19.99").paisa).toBe(1_999n);
    expect(bdtFromMajorString("0.1").paisa).toBe(10n);
    expect(bdtFromMajorString("0.2").paisa).toBe(20n);
    expect(
      addBdt(bdtFromMajorString("0.10"), bdtFromMajorString("0.20")).paisa,
    ).toBe(30n);
    expect(bdtFromMajorString("1,25,000.50").paisa).toBe(12_500_050n);
    expect(bdtFromMajorString("-25.05").paisa).toBe(-2_505n);

    expect(() => bdtFromMajorString("10.999")).toThrow(RangeError);
    expect(() => bdtFromMajorString("BDT 100")).toThrow(RangeError);
    expect(() => bdtFromMajorString("")).toThrow(RangeError);
  });

  it("performs exact arithmetic, basis-point math, and deterministic rounding", () => {
    const base = bdtFromMajorString("1000.00");
    const tax = applyBasisPoints(base, 1_500n); // 15%
    expect(tax.paisa).toBe(15_000n);
    expect(addBdt(base, tax).paisa).toBe(115_000n);
    expect(subtractBdt(base, tax).paisa).toBe(85_000n);
    expect(multiplyBdt(bdtFromMajorString("299.00"), 12).paisa).toBe(358_800n);
    expect(negateBdt(bdtFromPaisa(500n)).paisa).toBe(-500n);
    expect(compareBdt(base, tax)).toBe(1);

    // Exact .5 paisa tie: 1 paisa * 5000 bps = 0.5 paisa
    expect(applyBasisPoints(bdtFromPaisa(1n), 5_000n, "HALF_EVEN").paisa).toBe(
      0n,
    );
    expect(applyBasisPoints(bdtFromPaisa(3n), 5_000n, "HALF_EVEN").paisa).toBe(
      2n,
    );
    expect(applyBasisPoints(bdtFromPaisa(1n), 5_000n, "HALF_UP").paisa).toBe(
      1n,
    );
    expect(applyBasisPoints(bdtFromPaisa(1n), 5_000n, "FLOOR").paisa).toBe(0n);
    expect(applyBasisPoints(bdtFromPaisa(1n), 5_000n, "CEIL").paisa).toBe(1n);
  });

  it("computes percentage discounts and mid-cycle prorations safely", () => {
    const gross = bdtFromMajorString("699.00");
    const { discount, net } = calculatePercentageDiscount(gross, 2_000n); // 20%
    expect(discount.paisa).toBe(13_980n);
    expect(net.paisa).toBe(55_920n);
    expect(addBdt(discount, net).paisa).toBe(gross.paisa);

    expect(() => calculatePercentageDiscount(gross, 10_001n)).toThrow(
      RangeError,
    );

    const prorated = prorateBdt(bdtFromMajorString("300.00"), 10, 30);
    expect(prorated.paisa).toBe(10_000n);
  });

  it("allocates paisa across weights with zero lost paisa", () => {
    const total = bdtFromPaisa(100n);
    const shares = allocateBdt(total, [1, 1, 1]);
    expect(shares.map((s) => s.paisa)).toEqual([34n, 33n, 33n]);
    expect(sumBdt(shares).paisa).toBe(total.paisa);

    // Example consultation fee split: 85% provider settlement, 15% platform commission
    const consultationFee = bdtFromMajorString("799.00");
    const [providerShare, commissionShare] = allocateBdt(consultationFee, [
      85, 15,
    ]);
    expect(providerShare?.paisa).toBe(67_915n);
    expect(commissionShare?.paisa).toBe(11_985n);
    expect(addBdt(providerShare!, commissionShare!).paisa).toBe(
      consultationFee.paisa,
    );
  });

  it("formats BDT amounts deterministically with South-Asian grouping", () => {
    expect(formatBdt(bdtFromMajorString("125000.50"))).toBe("BDT 1,25,000.50");
    expect(formatBdt(bdtFromMajorString("125000.50"), { style: "symbol" })).toBe(
      "৳1,25,000.50",
    );
    expect(formatBdt(bdtFromMajorString("-25.05"))).toBe("-BDT 25.05");
    expect(
      formatBdt(bdtFromMajorString("125000.50"), { grouping: false }),
    ).toBe("BDT 125000.50");
  });

  it("enforces zero-sum balance on double-entry ledger journals", () => {
    const amount = bdtFromMajorString("1499.00");
    expect(() =>
      assertBalancedLedgerJournal([
        { direction: "DEBIT", amount },
        { direction: "CREDIT", amount },
      ]),
    ).not.toThrow();

    expect(() =>
      assertBalancedLedgerJournal([
        { direction: "DEBIT", amount },
        { direction: "CREDIT", amount: bdtFromMajorString("1498.99") },
      ]),
    ).toThrow(RangeError);
  });
});

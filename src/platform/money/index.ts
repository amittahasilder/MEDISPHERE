/**
 * Integer minor-unit Bangladeshi Taka (BDT) money utilities.
 *
 * All monetary amounts in MediSphere are represented as exact `bigint` paisa
 * (1 BDT = 100 paisa). Floating-point arithmetic is strictly prohibited in
 * pricing, invoicing, proration, commission, refund, and ledger calculations.
 */

export const BDT_CURRENCY = "BDT" as const;
export const PAISA_PER_BDT = 100n;
export const BASIS_POINTS_SCALE = 10_000n;

export type BdtRoundingMode = "HALF_EVEN" | "HALF_UP" | "FLOOR" | "CEIL";

export interface BdtMoney {
  readonly currency: typeof BDT_CURRENCY;
  readonly paisa: bigint;
}

const MAJOR_AMOUNT_REGEX = /^([+-])?(\d+)(?:\.(\d{1,2}))?$/;

function assertIntegerBigInt(value: bigint | number, label: string): bigint {
  if (typeof value === "bigint") {
    return value;
  }
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new RangeError(`${label} must be a finite integer (received ${value})`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(
      `${label} exceeds safe JS integer bounds; pass bigint instead`,
    );
  }
  return BigInt(value);
}

export function bdtFromPaisa(paisa: bigint | number): BdtMoney {
  return Object.freeze({
    currency: BDT_CURRENCY,
    paisa: assertIntegerBigInt(paisa, "paisa"),
  });
}

export const ZERO_BDT: BdtMoney = bdtFromPaisa(0n);

/**
 * Parses a decimal BDT string (e.g., "1499.50", "500", "-25.05") into exact paisa
 * using string arithmetic — zero floating-point conversion.
 */
export function bdtFromMajorString(amount: string): BdtMoney {
  const trimmed = amount.trim().replaceAll(",", "");
  const match = MAJOR_AMOUNT_REGEX.exec(trimmed);
  if (!match) {
    throw new RangeError(
      `Invalid BDT major amount "${amount}". Expected up to 2 decimal places.`,
    );
  }

  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2] ?? "0");
  const fractionalRaw = match[3] ?? "";
  const fractionalPaisa = BigInt(fractionalRaw.padEnd(2, "0"));

  const totalPaisa = (whole * PAISA_PER_BDT + fractionalPaisa) * sign;
  return bdtFromPaisa(totalPaisa);
}

export function assertNonNegativeBdt(money: BdtMoney, label = "amount"): void {
  if (money.paisa < 0n) {
    throw new RangeError(`${label} cannot be negative`);
  }
}

export function addBdt(a: BdtMoney, b: BdtMoney): BdtMoney {
  return bdtFromPaisa(a.paisa + b.paisa);
}

export function sumBdt(values: readonly BdtMoney[]): BdtMoney {
  let total = 0n;
  for (const value of values) {
    total += value.paisa;
  }
  return bdtFromPaisa(total);
}

export function subtractBdt(a: BdtMoney, b: BdtMoney): BdtMoney {
  return bdtFromPaisa(a.paisa - b.paisa);
}

export function negateBdt(money: BdtMoney): BdtMoney {
  return bdtFromPaisa(-money.paisa);
}

export function multiplyBdt(
  money: BdtMoney,
  quantity: bigint | number,
): BdtMoney {
  const q = assertIntegerBigInt(quantity, "quantity");
  return bdtFromPaisa(money.paisa * q);
}

export function compareBdt(a: BdtMoney, b: BdtMoney): -1 | 0 | 1 {
  if (a.paisa < b.paisa) return -1;
  if (a.paisa > b.paisa) return 1;
  return 0;
}

export function isZeroBdt(money: BdtMoney): boolean {
  return money.paisa === 0n;
}

/**
 * Exact integer division `numerator / denominator` with deterministic rounding.
 * `denominator` must be strictly positive.
 */
export function divideIntegerRounded(
  numerator: bigint,
  denominator: bigint,
  roundingMode: BdtRoundingMode = "HALF_EVEN",
): bigint {
  if (denominator <= 0n) {
    throw new RangeError("denominator must be strictly positive");
  }

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n) {
    return quotient;
  }

  const isNegative = numerator < 0n;
  const absRemainder = isNegative ? -remainder : remainder;
  const doubledRemainder = absRemainder * 2n;

  switch (roundingMode) {
    case "FLOOR":
      return isNegative ? quotient - 1n : quotient;
    case "CEIL":
      return isNegative ? quotient : quotient + 1n;
    case "HALF_UP": {
      if (doubledRemainder >= denominator) {
        return isNegative ? quotient - 1n : quotient + 1n;
      }
      return quotient;
    }
    case "HALF_EVEN": {
      if (doubledRemainder > denominator) {
        return isNegative ? quotient - 1n : quotient + 1n;
      }
      if (doubledRemainder < denominator) {
        return quotient;
      }
      // Exact tie: round to nearest even integer
      const isQuotientEven = quotient % 2n === 0n;
      if (isQuotientEven) {
        return quotient;
      }
      return isNegative ? quotient - 1n : quotient + 1n;
    }
  }
}

/**
 * Applies basis points (10,000 bps = 100%, e.g., 1500 bps = 15.00%) using exact integer math.
 */
export function applyBasisPoints(
  money: BdtMoney,
  basisPoints: bigint | number,
  roundingMode: BdtRoundingMode = "HALF_EVEN",
): BdtMoney {
  const bps = assertIntegerBigInt(basisPoints, "basisPoints");
  if (bps < 0n) {
    throw new RangeError("basisPoints cannot be negative");
  }
  const scaled = money.paisa * bps;
  return bdtFromPaisa(
    divideIntegerRounded(scaled, BASIS_POINTS_SCALE, roundingMode),
  );
}

/**
 * Computes a percentage discount capped to [0, gross.paisa] so invoices never go negative.
 */
export function calculatePercentageDiscount(
  gross: BdtMoney,
  discountBasisPoints: bigint | number,
  roundingMode: BdtRoundingMode = "HALF_EVEN",
): { readonly discount: BdtMoney; readonly net: BdtMoney } {
  assertNonNegativeBdt(gross, "gross");
  const bps = assertIntegerBigInt(discountBasisPoints, "discountBasisPoints");
  if (bps < 0n || bps > BASIS_POINTS_SCALE) {
    throw new RangeError(
      "discountBasisPoints must be between 0 and 10000 (0% to 100%)",
    );
  }
  const rawDiscount = applyBasisPoints(gross, bps, roundingMode);
  const clampedPaisa =
    rawDiscount.paisa > gross.paisa ? gross.paisa : rawDiscount.paisa;
  const discount = bdtFromPaisa(clampedPaisa);
  return {
    discount,
    net: subtractBdt(gross, discount),
  };
}

/**
 * Computes exact integer proration for mid-cycle subscription upgrades/downgrades.
 */
export function prorateBdt(
  periodAmount: BdtMoney,
  billableUnits: bigint | number,
  totalPeriodUnits: bigint | number,
  roundingMode: BdtRoundingMode = "HALF_EVEN",
): BdtMoney {
  assertNonNegativeBdt(periodAmount, "periodAmount");
  const billable = assertIntegerBigInt(billableUnits, "billableUnits");
  const total = assertIntegerBigInt(totalPeriodUnits, "totalPeriodUnits");
  if (total <= 0n) {
    throw new RangeError("totalPeriodUnits must be positive");
  }
  if (billable < 0n || billable > total) {
    throw new RangeError("billableUnits must be between 0 and totalPeriodUnits");
  }
  return bdtFromPaisa(
    divideIntegerRounded(periodAmount.paisa * billable, total, roundingMode),
  );
}

/**
 * Splits a BDT amount across weighted recipients using the largest-remainder method.
 * Guarantees the sum of allocated shares equals the exact input paisa with zero drift.
 */
export function allocateBdt(
  money: BdtMoney,
  weights: readonly (bigint | number)[],
): readonly BdtMoney[] {
  assertNonNegativeBdt(money, "money");
  if (weights.length === 0) {
    throw new RangeError("weights must contain at least one element");
  }

  const normalizedWeights = weights.map((weight, index) => {
    const w = assertIntegerBigInt(weight, `weights[${index}]`);
    if (w < 0n) {
      throw new RangeError(`weights[${index}] cannot be negative`);
    }
    return w;
  });

  const weightSum = normalizedWeights.reduce((acc, w) => acc + w, 0n);
  if (weightSum <= 0n) {
    throw new RangeError("sum of weights must be strictly positive");
  }

  const shares = normalizedWeights.map((w, index) => {
    const product = money.paisa * w;
    return {
      index,
      base: product / weightSum,
      remainder: product % weightSum,
    };
  });

  const allocatedBase = shares.reduce((acc, item) => acc + item.base, 0n);
  let leftoverPaisa = money.paisa - allocatedBase;

  const rankedByRemainder = [...shares].sort((a, b) => {
    if (a.remainder !== b.remainder) {
      return a.remainder > b.remainder ? -1 : 1;
    }
    return a.index - b.index;
  });

  const finalPaisa = shares.map((s) => s.base);
  for (const item of rankedByRemainder) {
    if (leftoverPaisa <= 0n) break;
    finalPaisa[item.index] = (finalPaisa[item.index] ?? 0n) + 1n;
    leftoverPaisa -= 1n;
  }

  return finalPaisa.map((paisa) => bdtFromPaisa(paisa));
}

export interface FormatBdtOptions {
  readonly style?: "code" | "symbol";
  readonly grouping?: boolean;
}

function addSouthAsianGrouping(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const leading = digits.slice(0, -3);
  const groupedLeading = leading.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedLeading},${lastThree}`;
}

/**
 * Formats integer paisa deterministically without floating-point conversion.
 * Defaults to Bangladesh/South-Asian digit grouping (e.g., `BDT 1,25,000.50`).
 */
export function formatBdt(
  money: BdtMoney,
  options: FormatBdtOptions = {},
): string {
  const { style = "code", grouping = true } = options;
  const isNegative = money.paisa < 0n;
  const absPaisa = isNegative ? -money.paisa : money.paisa;
  const whole = (absPaisa / PAISA_PER_BDT).toString();
  const fraction = (absPaisa % PAISA_PER_BDT).toString().padStart(2, "0");
  const formattedWhole = grouping ? addSouthAsianGrouping(whole) : whole;
  const prefix = style === "symbol" ? "৳" : "BDT ";
  const sign = isNegative ? "-" : "";
  return `${sign}${prefix}${formattedWhole}.${fraction}`;
}

export interface LedgerEntryAmount {
  readonly direction: "DEBIT" | "CREDIT";
  readonly amount: BdtMoney;
}

/**
 * Validates that a double-entry ledger journal balances to zero in exact paisa.
 */
export function assertBalancedLedgerJournal(
  entries: readonly LedgerEntryAmount[],
): void {
  if (entries.length < 2) {
    throw new RangeError(
      "A double-entry journal must contain at least two entries",
    );
  }
  let debits = 0n;
  let credits = 0n;
  for (const entry of entries) {
    assertNonNegativeBdt(entry.amount, "ledger entry amount");
    if (entry.direction === "DEBIT") {
      debits += entry.amount.paisa;
    } else {
      credits += entry.amount.paisa;
    }
  }
  if (debits !== credits) {
    throw new RangeError(
      `Unbalanced ledger journal: debits (${debits}) != credits (${credits})`,
    );
  }
}

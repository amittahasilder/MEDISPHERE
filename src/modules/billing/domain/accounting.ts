import {
  assertBalancedLedgerJournal,
  bdtFromPaisa,
  type BdtMoney,
  type LedgerEntryAmount,
} from "@/platform/money";
import { AuthorizationError, ValidationError } from "@/platform/errors";
import type { InvoiceId } from "@/types/common";

/**
 * Five strictly separated financial accounting streams.
 * Consultation fees, platform subscriptions, platform commissions, refunds,
 * and provider settlements MUST NEVER be commingled into a single flat revenue stream.
 */
export type FinancialStream =
  | "PLATFORM_SUBSCRIPTION"
  | "CONSULTATION_FEE"
  | "PLATFORM_COMMISSION"
  | "REFUND"
  | "PROVIDER_SETTLEMENT";

export type LedgerAccountCode =
  | "ASSET_GATEWAY_CLEARING"
  | "LIABILITY_CONSULTATION_ESCROW"
  | "LIABILITY_PROVIDER_PAYABLE"
  | "LIABILITY_DEFERRED_SUBSCRIPTION_REVENUE"
  | "REVENUE_PLATFORM_SUBSCRIPTION"
  | "REVENUE_PLATFORM_COMMISSION"
  | "CONTRA_REVENUE_SUBSCRIPTION_REFUND"
  | "EXPENSE_GATEWAY_FEE";

export type LedgerAccountType =
  | "ASSET"
  | "LIABILITY"
  | "REVENUE"
  | "CONTRA_REVENUE"
  | "EXPENSE";

export type InvoiceStatus =
  | "DRAFT"
  | "OPEN"
  | "PAID"
  | "VOID"
  | "UNCOLLECTIBLE";

export type InvoiceRefundState =
  | "NONE"
  | "PARTIALLY_REFUNDED"
  | "FULLY_REFUNDED";

export type PaymentEnvironmentMode = "SANDBOX" | "LIVE";

export interface LedgerAccountDefinition {
  readonly code: LedgerAccountCode;
  readonly name: string;
  readonly accountType: LedgerAccountType;
  readonly defaultStream: FinancialStream;
}

export const LEDGER_ACCOUNT_CATALOG: readonly LedgerAccountDefinition[] =
  Object.freeze([
    {
      code: "ASSET_GATEWAY_CLEARING",
      name: "Payment Gateway Clearing Asset (BDT)",
      accountType: "ASSET",
      defaultStream: "PLATFORM_SUBSCRIPTION",
    },
    {
      code: "LIABILITY_CONSULTATION_ESCROW",
      name: "Consultation Escrow Clearing Liability",
      accountType: "LIABILITY",
      defaultStream: "CONSULTATION_FEE",
    },
    {
      code: "LIABILITY_PROVIDER_PAYABLE",
      name: "Verified Provider Net Settlement Payable",
      accountType: "LIABILITY",
      defaultStream: "PROVIDER_SETTLEMENT",
    },
    {
      code: "LIABILITY_DEFERRED_SUBSCRIPTION_REVENUE",
      name: "Deferred SaaS Subscription Revenue",
      accountType: "LIABILITY",
      defaultStream: "PLATFORM_SUBSCRIPTION",
    },
    {
      code: "REVENUE_PLATFORM_SUBSCRIPTION",
      name: "Platform SaaS Subscription Revenue",
      accountType: "REVENUE",
      defaultStream: "PLATFORM_SUBSCRIPTION",
    },
    {
      code: "REVENUE_PLATFORM_COMMISSION",
      name: "Platform Consultation Commission Revenue",
      accountType: "REVENUE",
      defaultStream: "PLATFORM_COMMISSION",
    },
    {
      code: "CONTRA_REVENUE_SUBSCRIPTION_REFUND",
      name: "Subscription Refunds & Credit Contra-Revenue",
      accountType: "CONTRA_REVENUE",
      defaultStream: "REFUND",
    },
    {
      code: "EXPENSE_GATEWAY_FEE",
      name: "Payment Gateway Processing Expense",
      accountType: "EXPENSE",
      defaultStream: "PLATFORM_SUBSCRIPTION",
    },
  ]);

export interface InvoiceHeaderContract {
  readonly id: InvoiceId;
  readonly stream: "PLATFORM_SUBSCRIPTION" | "CONSULTATION_FEE";
  readonly status: InvoiceStatus;
  readonly subtotal: BdtMoney;
  readonly discountTotal: BdtMoney;
  readonly total: BdtMoney;
  readonly amountPaid: BdtMoney;
  readonly amountRefunded: BdtMoney;
}

export interface JournalEntryDraft {
  readonly accountCode: LedgerAccountCode;
  readonly direction: "DEBIT" | "CREDIT";
  readonly amountMinor: bigint;
  readonly memo?: string;
}

const STREAM_ALLOWED_ACCOUNT_MAP: Readonly<
  Record<FinancialStream, ReadonlySet<LedgerAccountCode>>
> = Object.freeze({
  PLATFORM_SUBSCRIPTION: new Set<LedgerAccountCode>([
    "ASSET_GATEWAY_CLEARING",
    "LIABILITY_DEFERRED_SUBSCRIPTION_REVENUE",
    "REVENUE_PLATFORM_SUBSCRIPTION",
    "EXPENSE_GATEWAY_FEE",
  ]),
  CONSULTATION_FEE: new Set<LedgerAccountCode>([
    "ASSET_GATEWAY_CLEARING",
    "LIABILITY_CONSULTATION_ESCROW",
    "LIABILITY_PROVIDER_PAYABLE",
  ]),
  PLATFORM_COMMISSION: new Set<LedgerAccountCode>([
    "LIABILITY_CONSULTATION_ESCROW",
    "REVENUE_PLATFORM_COMMISSION",
  ]),
  REFUND: new Set<LedgerAccountCode>([
    "ASSET_GATEWAY_CLEARING",
    "CONTRA_REVENUE_SUBSCRIPTION_REFUND",
    "LIABILITY_CONSULTATION_ESCROW",
    "LIABILITY_DEFERRED_SUBSCRIPTION_REVENUE",
    "REVENUE_PLATFORM_SUBSCRIPTION",
  ]),
  PROVIDER_SETTLEMENT: new Set<LedgerAccountCode>([
    "LIABILITY_PROVIDER_PAYABLE",
    "ASSET_GATEWAY_CLEARING",
    "EXPENSE_GATEWAY_FEE",
  ]),
});

/**
 * Pure domain validator verifying double-entry balance AND strict stream isolation:
 * - Gross doctor consultation funds can NEVER be booked as platform subscription revenue.
 * - Debits equal Credits in exact `BigInt` BDT paisa with strictly positive entries.
 */
export function assertValidDoubleEntryJournalDraft(params: {
  readonly stream: FinancialStream;
  readonly entries: readonly JournalEntryDraft[];
}): void {
  if (params.entries.length < 2) {
    throw new ValidationError(
      "A double-entry journal must contain at least two entries.",
    );
  }

  const allowedAccounts = STREAM_ALLOWED_ACCOUNT_MAP[params.stream];
  const moneyEntries: LedgerEntryAmount[] = [];

  for (const entry of params.entries) {
    if (entry.amountMinor <= 0n) {
      throw new ValidationError(
        `Ledger entry amount must be strictly positive (got ${entry.amountMinor}).`,
      );
    }
    if (!allowedAccounts.has(entry.accountCode)) {
      throw new AuthorizationError(
        `Account "${entry.accountCode}" is prohibited for accounting stream "${params.stream}".`,
      );
    }
    moneyEntries.push({
      direction: entry.direction,
      amount: bdtFromPaisa(entry.amountMinor),
    });
  }

  try {
    assertBalancedLedgerJournal(moneyEntries);
  } catch (error) {
    throw new ValidationError(
      error instanceof Error ? error.message : "Unbalanced ledger journal.",
    );
  }
}

export function deriveInvoiceRefundState(
  amountPaidMinor: bigint,
  amountRefundedMinor: bigint,
): InvoiceRefundState {
  if (amountRefundedMinor <= 0n) return "NONE";
  if (amountPaidMinor > 0n && amountRefundedMinor >= amountPaidMinor) {
    return "FULLY_REFUNDED";
  }
  return "PARTIALLY_REFUNDED";
}

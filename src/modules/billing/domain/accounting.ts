import type { BdtMoney } from "@/platform/money";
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

export type InvoiceStatus =
  | "DRAFT"
  | "OPEN"
  | "PAID"
  | "VOID"
  | "UNCOLLECTIBLE"
  | "REFUNDED";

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

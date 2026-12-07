import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./domain/accounting";
export * from "./providers/adapter";

export const BILLING_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "billing",
  name: "Billing, Ledger & Payment Adapters",
  boundedContext:
    "Invoices, double-entry BDT paisa ledger separating subscriptions, consultation fees, commissions, refunds, provider settlements, and future bKash/SSLCOMMERZ adapters (live payments disabled).",
  status: "foundation_boundary",
  ownsTables: [
    "invoices",
    "invoice_line_items",
    "payment_transactions",
    "consultation_orders",
    "commission_entries",
    "refunds",
    "settlement_batches",
    "settlement_lines",
    "ledger_journals",
    "ledger_entries",
    "webhook_events",
  ],
});

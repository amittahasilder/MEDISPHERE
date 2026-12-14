import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./domain/accounting";
export * from "./domain/idempotency";
export * from "./invoice-service";
export * from "./ledger-service";
export * from "./payment-service";
export * from "./providers/adapter";
export * from "./providers/mock-sandbox-adapter";
export * from "./query-and-admin-service";
export * from "./refund-service";

export const BILLING_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "billing",
  name: "Billing, Ledger & Payment Adapters",
  boundedContext:
    "Billing customers, immutable server-computed invoices, credit adjustments, payment transactions/attempts/events, full & partial refunds, idempotency registry, balanced double-entry BDT paisa ledger separating five accounting streams, and sandbox-isolated payment adapters (live payments disabled).",
  status: "foundation_boundary",
  ownsTables: [
    "billing_customers",
    "invoices",
    "invoice_line_items",
    "invoice_adjustments",
    "payment_transactions",
    "payment_attempts",
    "payment_event_records",
    "refunds",
    "ledger_accounts",
    "ledger_journals",
    "ledger_entries",
    "idempotency_keys",
  ],
});

# MediSphere Double-Entry BDT Financial Ledger (STEP 06D)

## 1. Five Separated Accounting Streams
MediSphere strictly isolates financial events across five `FinancialStream` domains (`src/modules/billing/domain/accounting.ts`):

1. `PLATFORM_SUBSCRIPTION` — Platform SaaS subscription fees (`PATIENT`, `DOCTOR`, `ENTERPRISE`).
2. `CONSULTATION_FEE` — Reserved for gross consultation collections held in escrow (`LIABILITY_CONSULTATION_ESCROW`). **Prohibited by both TypeScript validation and PostgreSQL trigger from posting to `REVENUE_PLATFORM_SUBSCRIPTION`.**
3. `PLATFORM_COMMISSION` — Platform facilitation commission recognized when consultations settle.
4. `REFUND` — Full/partial refund reversals (`CONTRA_REVENUE_SUBSCRIPTION_REFUND`, escrow/clearing reversals).
5. `PROVIDER_SETTLEMENT` — Net payouts to verified clinicians/organizations (`LIABILITY_PROVIDER_PAYABLE`).

## 2. Chart of Accounts (`ledger_accounts`)
- `ASSET_GATEWAY_CLEARING` (`ASSET`) — Payment gateway clearing balance in BDT paisa.
- `LIABILITY_CONSULTATION_ESCROW` (`LIABILITY`) — Client consultation funds held on behalf of providers.
- `LIABILITY_PROVIDER_PAYABLE` (`LIABILITY`) — Verified payable balances owed to providers.
- `LIABILITY_DEFERRED_SUBSCRIPTION_REVENUE` (`LIABILITY`) — Unearned multi-period subscription obligation.
- `REVENUE_PLATFORM_SUBSCRIPTION` (`REVENUE`) — Platform SaaS subscription revenue.
- `REVENUE_PLATFORM_COMMISSION` (`REVENUE`) — Platform commission revenue.
- `CONTRA_REVENUE_SUBSCRIPTION_REFUND` (`CONTRA_REVENUE`) — Refund & credit note contra-revenue offset.
- `EXPENSE_GATEWAY_FEE` (`EXPENSE`) — Gateway transaction processing fee.

## 3. Recognition Policy & Entry Structure (STEP 06D)
- **Sandbox Subscription Settlement (`PLATFORM_SUBSCRIPTION`):**
  - `DEBIT` `ASSET_GATEWAY_CLEARING` (`settledAmountMinor`)
  - `CREDIT` `REVENUE_PLATFORM_SUBSCRIPTION` (`settledAmountMinor`)
- **Sandbox Refund (`REFUND`):**
  - `DEBIT` `CONTRA_REVENUE_SUBSCRIPTION_REFUND` (`refundAmountMinor`)
  - `CREDIT` `ASSET_GATEWAY_CLEARING` (`refundAmountMinor`)
- **Explicit Full Reversal (`reverseLedgerJournal`):**
  - Creates a new `POSTED` journal mirroring every leg (`DEBIT` ↔ `CREDIT`) with `reversesJournalId` linking to the original journal, transitioning original status from `POSTED` -> `REVERSED` without mutating historical entries.

## 4. Database-Enforced Posting & Immutability Guarantees
- **Balanced Commit Boundary:** `ledger_journals` rows start in `DRAFT` while positive `ledger_entries` (`amount_minor > 0`) are inserted, then transition to `POSTED`. `CONSTRAINT TRIGGER ledger_journals_balanced_on_commit` (`DEFERRABLE INITIALLY DEFERRED`) aborts any transaction attempting to commit a `POSTED` or `REVERSED` journal with fewer than 2 entries or `SUM(DEBIT) <> SUM(CREDIT)`.
- **Duplicate Prevention:** Unique `financial_event_key` blocks duplicate posting for the same economic event.
- **Immutability Triggers (`ERRCODE 42501`):** `ledger_entries` rejects all `UPDATE`, `DELETE`, and post-finalization `INSERT` operations; finalized `ledger_journals` forbid `DELETE` and allow only the clean `POSTED -> REVERSED` status marker without changing amounts, currency, owner, or source references.
- **Live vs Sandbox Isolation:** `getSeparatedFinancialRevenueReport` queries `isSimulated = false AND environmentMode = 'LIVE'` separately from `SANDBOX` rows, ensuring simulated sandbox transactions never inflate live financial reporting.

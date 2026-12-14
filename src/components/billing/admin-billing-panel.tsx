"use client";

import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";

interface AdminBillingPayload {
  readonly environmentSafety: {
    readonly appEnv: string;
    readonly livePaymentsEnabled: boolean;
    readonly sandboxPaymentsEnabled: boolean;
    readonly bkashLiveEnabled: boolean;
    readonly sslcommerzLiveEnabled: boolean;
  };
  readonly revenueReport: {
    readonly liveRealizedRevenue: {
      readonly grossSubscriptionRevenueMinor: string;
      readonly subscriptionRefundContraMinor: string;
      readonly netSubscriptionRevenueMinor: string;
    };
    readonly sandboxSimulatedNonRealTotals: {
      readonly label: string;
      readonly grossSubscriptionRevenueMinor: string;
      readonly subscriptionRefundContraMinor: string;
      readonly netSubscriptionRevenueMinor: string;
    };
  };
  readonly payments: ReadonlyArray<{
    readonly id: string;
    readonly status: string;
    readonly isSimulated: boolean;
    readonly expectedAmountMinor: string;
    readonly invoice?: { readonly invoiceNumber: string };
  }>;
  readonly refunds: ReadonlyArray<{
    readonly id: string;
    readonly status: string;
    readonly amountMinor: string;
    readonly reason: string;
    readonly isSimulated: boolean;
    readonly invoice?: { readonly invoiceNumber: string };
  }>;
  readonly journals: ReadonlyArray<{
    readonly id: string;
    readonly journalNumber: string;
    readonly stream: string;
    readonly status: string;
    readonly isSimulated: boolean;
    readonly entries: ReadonlyArray<{
      readonly id: string;
      readonly direction: string;
      readonly amountMinor: string;
      readonly account: { readonly code: string; readonly name: string };
    }>;
  }>;
  readonly quotationRequests: ReadonlyArray<{
    readonly id: string;
    readonly quoteReference: string;
    readonly createdAt: string;
    readonly details: Record<string, unknown>;
  }>;
}

export function AdminBillingPanel({ locale }: { readonly locale: UiLocale }) {
  const dict = getBillingDictionary(locale);
  const [data, setData] = useState<AdminBillingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/billing", { cache: "no-store" });
      const json = (await res.json()) as AdminBillingPayload & {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          json.error?.message ?? "Finance Admin authorization required.",
        );
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load billing.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadBilling();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadBilling]);

  async function reviewRefund(refundId: string, decision: "APPROVE" | "REJECT") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/billing/refunds/${refundId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          note: `Finance Admin ${decision} via Admin Billing Console`,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Refund review failed.");
      }
      setNotice(`Refund ${refundId.slice(0, 8)} ${decision.toLowerCase()}d.`);
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Review failed.");
    } finally {
      setBusy(false);
    }
  }

  async function triggerSandboxSettle(
    paymentTransactionId: string,
    scenario: "SUCCEEDED" | "FAILED",
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/billing/sandbox-settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentTransactionId, scenario }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Sandbox settlement blocked.");
      }
      setNotice(`Sandbox payment ${paymentTransactionId.slice(0, 8)} -> ${scenario}.`);
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Settlement failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#0F172A]">
          {dict.adminBillingTitle}
        </h1>
        <button
          type="button"
          onClick={() => void loadBilling()}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          {dict.refreshLabel}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
        >
          {dict.errorPrefix} {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
        >
          {notice}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.loadingText}
        </div>
      ) : data ? (
        <>
          {/* Strictly Separated Real vs Sandbox Revenue Cards */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                LIVE LEDGER ONLY
              </span>
              <h2 className="mt-2 text-sm font-bold text-[#0F172A]">
                {dict.realRevenueLabel}
              </h2>
              <p className="mt-2 text-2xl font-bold text-[#0F172A]">
                {formatBdtMinorClient(
                  data.revenueReport.liveRealizedRevenue
                    .netSubscriptionRevenueMinor,
                )}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Live payments enabled:{" "}
                {String(data.environmentSafety.livePaymentsEnabled)} · bKash:{" "}
                {String(data.environmentSafety.bkashLiveEnabled)} · SSLCOMMERZ:{" "}
                {String(data.environmentSafety.sslcommerzLiveEnabled)}
              </p>
            </section>

            <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                {dict.sandboxOnlyBadge}
              </span>
              <h2 className="mt-2 text-sm font-bold text-[#0F172A]">
                {dict.simulatedTotalLabel}
              </h2>
              <p className="mt-2 text-2xl font-bold text-amber-900">
                {formatBdtMinorClient(
                  data.revenueReport.sandboxSimulatedNonRealTotals
                    .netSubscriptionRevenueMinor,
                )}
              </p>
              <p className="mt-1 text-[11px] text-amber-800">
                Gross simulated:{" "}
                {formatBdtMinorClient(
                  data.revenueReport.sandboxSimulatedNonRealTotals
                    .grossSubscriptionRevenueMinor,
                )}{" "}
                · Simulated refunds:{" "}
                {formatBdtMinorClient(
                  data.revenueReport.sandboxSimulatedNonRealTotals
                    .subscriptionRefundContraMinor,
                )}
              </p>
            </section>
          </div>

          {/* Pending Refunds Review Queue */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-[#0F172A]">
              Refund Review Queue
            </h2>
            {data.refunds.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">{dict.emptyText}</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Invoice</th>
                      <th className="px-3 py-2">Amount</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Reason</th>
                      <th className="px-3 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.refunds.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-mono">
                          {r.invoice?.invoiceNumber ?? r.id.slice(0, 8)}
                        </td>
                        <td className="px-3 py-2 font-semibold">
                          {formatBdtMinorClient(r.amountMinor)}
                        </td>
                        <td className="px-3 py-2">{r.status}</td>
                        <td className="px-3 py-2">{r.reason}</td>
                        <td className="px-3 py-2 space-x-2">
                          {r.status === "PENDING" && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => reviewRefund(r.id, "APPROVE")}
                                className="rounded bg-[#10B981] px-2.5 py-1 font-semibold text-white"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => reviewRefund(r.id, "REJECT")}
                                className="rounded border border-rose-300 px-2.5 py-1 font-semibold text-rose-700"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Sandbox Pending Payments (Non-Production Only) */}
          {data.environmentSafety.sandboxPaymentsEnabled &&
            data.environmentSafety.appEnv !== "production" && (
              <section className="rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-[#0F172A]">
                  Development Sandbox Payments (Non-Production Only)
                </h2>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Invoice</th>
                        <th className="px-3 py-2">Amount</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Sandbox Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono">
                            {p.invoice?.invoiceNumber ?? p.id.slice(0, 8)}
                          </td>
                          <td className="px-3 py-2 font-semibold">
                            {formatBdtMinorClient(p.expectedAmountMinor)}
                          </td>
                          <td className="px-3 py-2">{p.status}</td>
                          <td className="px-3 py-2 space-x-2">
                            {p.status === "PENDING" && p.isSimulated && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    triggerSandboxSettle(p.id, "SUCCEEDED")
                                  }
                                  className="rounded bg-[#0D9488] px-2.5 py-1 font-semibold text-white"
                                >
                                  Simulate Success
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    triggerSandboxSettle(p.id, "FAILED")
                                  }
                                  className="rounded border border-rose-300 px-2.5 py-1 font-semibold text-rose-700"
                                >
                                  Simulate Decline
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

          {/* Double-Entry Ledger Journals */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-[#0F172A]">
              Recent Double-Entry Ledger Journals
            </h2>
            {data.journals.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">{dict.emptyText}</p>
            ) : (
              <div className="mt-3 space-y-3 text-xs">
                {data.journals.map((j) => (
                  <div
                    key={j.id}
                    className="rounded-xl border border-slate-200 p-3"
                  >
                    <div className="flex flex-wrap justify-between gap-2 font-semibold">
                      <span className="font-mono">{j.journalNumber}</span>
                      <span>
                        {j.stream} · {j.status}{" "}
                        {j.isSimulated ? "(SANDBOX)" : "(LIVE)"}
                      </span>
                    </div>
                    <ul className="mt-2 space-y-1 text-slate-600">
                      {j.entries.map((e) => (
                        <li key={e.id} className="flex justify-between">
                          <span>
                            {e.direction} · {e.account.code} ({e.account.name})
                          </span>
                          <span className="font-mono">
                            {formatBdtMinorClient(e.amountMinor)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";

interface InvoiceSummary {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly status: string;
  readonly totalPayableMinor: string;
  readonly refundedTotalMinor?: string;
  readonly isSimulated: boolean;
  readonly issuedAt: string | null;
  readonly createdAt: string;
}

interface InvoiceDetail extends InvoiceSummary {
  readonly subtotalMinor: string;
  readonly discountTotalMinor: string;
  readonly lineItems: ReadonlyArray<{
    readonly id: string;
    readonly description: string;
    readonly itemType: string;
    readonly netAmountMinor: string;
  }>;
  readonly adjustments: ReadonlyArray<{
    readonly id: string;
    readonly reason: string;
    readonly amountMinor: string;
  }>;
}

export function AccountInvoicesPanel({
  locale,
}: {
  readonly locale: UiLocale;
}) {
  const dict = getBillingDictionary(locale);
  const [category, setCategory] = useState<"PATIENT" | "DOCTOR">("PATIENT");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<InvoiceDetail | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/billing/invoices?category=${category}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        invoices?: InvoiceSummary[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Failed to load invoices.");
      }
      setInvoices(json.invoices ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error.");
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadInvoices();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadInvoices]);

  async function openInvoiceDetail(invoiceId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/billing/invoices/${invoiceId}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        invoice?: InvoiceDetail;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Could not load invoice detail.");
      }
      setSelectedDetail(json.invoice ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load detail.");
    } finally {
      setBusy(false);
    }
  }

  async function handleStartSandboxCheckout(invoiceId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/billing/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId, category }),
      });
      const json = (await res.json()) as {
        checkout?: { paymentTransactionId: string; expectedAmountMinor: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Checkout unavailable.");
      }
      setNotice(
        `Sandbox checkout created (${json.checkout?.paymentTransactionId.slice(0, 8)} · ${formatBdtMinorClient(json.checkout?.expectedAmountMinor)}). Settlement requires verified Finance Admin confirmation in sandbox mode.`,
      );
      await loadInvoices();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A]">
          {dict.accountInvoicesTitle}
        </h1>
        <p className="mt-1 text-xs text-slate-600">{dict.liveDisabledNotice}</p>
      </div>

      <div className="flex gap-2">
        {(["PATIENT", "DOCTOR"] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setCategory(cat);
              setSelectedDetail(null);
            }}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              category === cat
                ? "bg-[#0D9488] text-white"
                : "border border-slate-200 bg-white text-slate-700"
            }`}
          >
            {cat === "PATIENT" ? dict.patientCategory : dict.doctorCategory}
          </button>
        ))}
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
      ) : invoices.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.emptyText}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Invoice #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Payable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3 font-mono font-semibold text-[#0F172A]">
                    {inv.invoiceNumber}
                    {inv.isSimulated && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-amber-800">
                        SANDBOX
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {(inv.issuedAt ?? inv.createdAt).slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {formatBdtMinorClient(inv.totalPayableMinor)}
                  </td>
                  <td className="px-4 py-3">{inv.status}</td>
                  <td className="px-4 py-3 space-x-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openInvoiceDetail(inv.id)}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {locale === "bn" ? "বিস্তারিত" : "Details"}
                    </button>
                    {inv.status === "OPEN" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStartSandboxCheckout(inv.id)}
                        className="rounded-md bg-[#0D9488] px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
                      >
                        {locale === "bn" ? "স্যান্ডবক্স চেকআউট" : "Sandbox Checkout"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedDetail && (
        <section className="rounded-2xl border border-teal-200 bg-white p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F172A]">
              {selectedDetail.invoiceNumber}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedDetail(null)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
          <div className="mt-4 space-y-2 text-xs">
            {selectedDetail.lineItems.map((li) => (
              <div
                key={li.id}
                className="flex justify-between border-b border-slate-100 pb-2"
              >
                <span>
                  {li.description}{" "}
                  <span className="text-slate-400">({li.itemType})</span>
                </span>
                <span className="font-semibold">
                  {formatBdtMinorClient(li.netAmountMinor)}
                </span>
              </div>
            ))}
            <div className="flex justify-between pt-2 text-sm font-bold text-[#0F172A]">
              <span>Total Payable</span>
              <span>{formatBdtMinorClient(selectedDetail.totalPayableMinor)}</span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

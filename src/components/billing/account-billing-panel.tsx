"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";

interface BillingCustomerRecord {
  readonly legalName: string;
  readonly billingEmail: string;
  readonly billingPhone: string | null;
  readonly billingAddress: string | null;
}

interface PaymentRecord {
  readonly id: string;
  readonly status: string;
  readonly provider: string;
  readonly environmentMode: string;
  readonly isSimulated: boolean;
  readonly expectedAmountMinor: string;
  readonly settledAmountMinor: string | null;
  readonly createdAt: string;
}

interface RefundRecord {
  readonly id: string;
  readonly status: string;
  readonly amountMinor: string;
  readonly reason: string;
  readonly isSimulated: boolean;
  readonly createdAt: string;
  readonly invoice?: { readonly invoiceNumber: string };
}

export function AccountBillingPanel({ locale }: { readonly locale: UiLocale }) {
  const dict = getBillingDictionary(locale);
  const [category, setCategory] = useState<"PATIENT" | "DOCTOR">("PATIENT");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [legalName, setLegalName] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [billingPhone, setBillingPhone] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);

  // Refund request form
  const [refundPaymentId, setRefundPaymentId] = useState("");
  const [refundAmountMinor, setRefundAmountMinor] = useState("");
  const [refundReason, setRefundReason] = useState("");

  const loadBilling = useCallback(async (cat: "PATIENT" | "DOCTOR") => {
    try {
      const [profRes, payRes, refRes] = await Promise.all([
        fetch(`/api/billing/profile?category=${cat}`, { cache: "no-store" }),
        fetch(`/api/billing/payments?category=${cat}`, {
          cache: "no-store",
        }),
        fetch(`/api/billing/refunds?category=${cat}`, { cache: "no-store" }),
      ]);
      const profJson = (await profRes.json()) as {
        billingCustomer?: BillingCustomerRecord;
        error?: { message?: string };
      };
      if (!profRes.ok) {
        throw new Error(
          profJson.error?.message ?? "Failed to load billing profile.",
        );
      }
      const payJson = (await payRes.json()) as { payments?: PaymentRecord[] };
      const refJson = (await refRes.json()) as { refunds?: RefundRecord[] };

      if (profJson.billingCustomer) {
        setLegalName(profJson.billingCustomer.legalName);
        setBillingEmail(profJson.billingCustomer.billingEmail);
        setBillingPhone(profJson.billingCustomer.billingPhone ?? "");
        setBillingAddress(profJson.billingCustomer.billingAddress ?? "");
      }
      setPayments(payJson.payments ?? []);
      setRefunds(refJson.refunds ?? []);
      setError(null);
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
        void loadBilling(category);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [category, loadBilling]);

  async function handleProfileSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/billing/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          legalName,
          billingEmail,
          ...(billingPhone.trim() ? { billingPhone: billingPhone.trim() } : {}),
          ...(billingAddress.trim()
            ? { billingAddress: billingAddress.trim() }
            : {}),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Failed to save profile.");
      }
      setNotice(
        locale === "bn"
          ? "বিলিং প্রোফাইল সংরক্ষণ করা হয়েছে।"
          : "Billing profile updated.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRefundSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/billing/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentTransactionId: refundPaymentId,
          amountMinor: refundAmountMinor.trim(),
          reason: refundReason.trim(),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Refund request failed.");
      }
      setNotice(
        locale === "bn"
          ? "রিফান্ড অনুরোধ জমা হয়েছে (ফিন্যান্স অ্যাডমিনের অনুমোদনের অপেক্ষায়)।"
          : "Refund request submitted (pending Finance Admin review).",
      );
      setRefundAmountMinor("");
      setRefundReason("");
      await loadBilling(category);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refund failed.");
    } finally {
      setSaving(false);
    }
  }

  const succeededPayments = payments.filter((p) => p.status === "SUCCEEDED");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">
            {dict.accountBillingTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            {dict.liveDisabledNotice}
          </p>
        </div>
        <Link
          href="/account/invoices"
          className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          {dict.accountInvoicesTitle}
        </Link>
      </div>

      <div className="flex gap-2">
        {(["PATIENT", "DOCTOR"] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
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
      ) : (
        <>
          {/* Billing Profile Form */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-[#0F172A]">
              {locale === "bn" ? "বিলিং প্রোফাইল" : "Billing Profile"}
            </h2>
            <form
              onSubmit={handleProfileSave}
              className="mt-4 grid gap-4 sm:grid-cols-2"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "আইনি নাম" : "Legal Name"}
                </label>
                <input
                  required
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "বিলিং ইমেইল" : "Billing Email"}
                </label>
                <input
                  required
                  type="email"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "ফোন" : "Phone"}
                </label>
                <input
                  value={billingPhone}
                  onChange={(e) => setBillingPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "ঠিকানা" : "Billing Address"}
                </label>
                <input
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {locale === "bn" ? "প্রোফাইল সংরক্ষণ করুন" : "Save Profile"}
                </button>
              </div>
            </form>
          </section>

          {/* Payment History */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-[#0F172A]">
              {locale === "bn" ? "পেমেন্ট ইতিহাস" : "Payment History"}
            </h2>
            {payments.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">{dict.emptyText}</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Provider</th>
                      <th className="px-3 py-2">Amount</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-3 py-2">
                          {p.createdAt.slice(0, 10)}
                        </td>
                        <td className="px-3 py-2">
                          {p.provider}{" "}
                          {p.isSimulated && (
                            <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              {dict.sandboxOnlyBadge}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-semibold">
                          {formatBdtMinorClient(
                            p.settledAmountMinor ?? p.expectedAmountMinor,
                          )}
                        </td>
                        <td className="px-3 py-2">{p.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Refund Request & Status */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <h2 className="text-base font-bold text-[#0F172A]">
              {locale === "bn"
                ? "রিফান্ড অনুরোধ ও স্ট্যাটাস"
                : "Refund Requests & Status"}
            </h2>

            {succeededPayments.length > 0 && (
              <form
                onSubmit={handleRefundSubmit}
                className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Payment
                  </label>
                  <select
                    required
                    value={refundPaymentId}
                    onChange={(e) => setRefundPaymentId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Select payment…</option>
                    {succeededPayments.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id.slice(0, 8)} —{" "}
                        {formatBdtMinorClient(
                          p.settledAmountMinor ?? p.expectedAmountMinor,
                        )}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Amount (BDT paisa, e.g. 10000 = 100 BDT)
                  </label>
                  <input
                    required
                    pattern="^[1-9][0-9]*$"
                    value={refundAmountMinor}
                    onChange={(e) => setRefundAmountMinor(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    placeholder="10000"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Reason
                  </label>
                  <input
                    required
                    minLength={5}
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    placeholder="Reason for refund"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {locale === "bn" ? "রিফান্ড অনুরোধ করুন" : "Request Refund"}
                  </button>
                </div>
              </form>
            )}

            {refunds.length === 0 ? (
              <p className="text-xs text-slate-500">{dict.emptyText}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Invoice</th>
                      <th className="px-3 py-2">Amount</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {refunds.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2">
                          {r.invoice?.invoiceNumber ?? r.id.slice(0, 8)}
                        </td>
                        <td className="px-3 py-2 font-semibold">
                          {formatBdtMinorClient(r.amountMinor)}
                        </td>
                        <td className="px-3 py-2">{r.status}</td>
                        <td className="px-3 py-2">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

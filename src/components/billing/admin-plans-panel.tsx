"use client";

import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";
import type { PublicCatalogPlan } from "./pricing-catalog-view";

export function AdminPlansPanel({ locale }: { readonly locale: UiLocale }) {
  const dict = getBillingDictionary(locale);
  const [plans, setPlans] = useState<PublicCatalogPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [planCode, setPlanCode] = useState("PATIENT_PLUS");
  const [billingInterval, setBillingInterval] = useState<"MONTHLY" | "ANNUAL">(
    "MONTHLY",
  );
  const [unitAmountMinor, setUnitAmountMinor] = useState("29900");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/subscriptions/catalog", {
        cache: "no-store",
      });
      const json = (await res.json()) as { plans?: PublicCatalogPlan[] };
      setPlans(json.plans ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load catalog.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadPlans();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadPlans]);

  async function handlePublishPrice(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/plans/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planCode,
          billingInterval,
          pricingMode: "FIXED",
          unitAmountMinor,
          changeReason: reason,
        }),
      });
      const json = (await res.json()) as {
        price?: { version: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Price publish failed.");
      }
      setNotice(
        `Published immutable price version v${json.price?.version ?? "new"} for ${planCode}. Existing subscribers retain historical snapshots.`,
      );
      setReason("");
      await loadPlans();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Publish failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F172A]">
          {dict.adminPlansTitle}
        </h1>
        <p className="mt-1 text-xs text-slate-600">{dict.devPricingNotice}</p>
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

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-[#0F172A]">
          Publish New Immutable Price Version (MFA + Recent Auth Required)
        </h2>
        <form
          onSubmit={handlePublishPrice}
          className="mt-4 grid gap-4 sm:grid-cols-2"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Plan Code
            </label>
            <select
              value={planCode}
              onChange={(e) => setPlanCode(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {plans
                .filter((p) => p.code !== "ENTERPRISE_ENTERPRISE")
                .map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.displayName} ({p.code})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Billing Interval
            </label>
            <select
              value={billingInterval}
              onChange={(e) =>
                setBillingInterval(e.target.value as "MONTHLY" | "ANNUAL")
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="MONTHLY">MONTHLY</option>
              <option value="ANNUAL">ANNUAL</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Unit Amount (BDT Paisa, e.g. 29900 = BDT 299.00)
            </label>
            <input
              required
              pattern="^[1-9][0-9]*$"
              value={unitAmountMinor}
              onChange={(e) => setUnitAmountMinor(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Audit Reason
            </label>
            <input
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              placeholder="Development pricing adjustment"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              Publish Price Version
            </button>
          </div>
        </form>
      </section>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.loadingText}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Monthly</th>
                <th className="px-4 py-3">Annual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plans.map((p) => {
                const m = p.prices.find((x) => x.billingInterval === "MONTHLY");
                const a = p.prices.find((x) => x.billingInterval === "ANNUAL");
                return (
                  <tr key={p.code}>
                    <td className="px-4 py-3 font-semibold text-[#0F172A]">
                      {p.displayName}{" "}
                      <span className="font-mono text-[11px] text-slate-400">
                        ({p.code})
                      </span>
                    </td>
                    <td className="px-4 py-3">{p.category}</td>
                    <td className="px-4 py-3">
                      {m?.pricingMode === "CUSTOM_QUOTE"
                        ? "Custom Quote"
                        : `${formatBdtMinorClient(m?.unitAmountMinor)} (v${m?.version ?? 1})`}
                    </td>
                    <td className="px-4 py-3">
                      {a?.pricingMode === "CUSTOM_QUOTE"
                        ? "Custom Quote"
                        : `${formatBdtMinorClient(a?.unitAmountMinor)} (v${a?.version ?? 1})`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

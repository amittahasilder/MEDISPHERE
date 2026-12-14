"use client";

import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";

interface AdminCouponRow {
  readonly id: string;
  readonly code: string;
  readonly displayName: string;
  readonly discountType: "PERCENTAGE_BPS" | "FIXED_BDT_MINOR";
  readonly discountBps: number | null;
  readonly discountMinor: string | null;
  readonly restrictedCategory: string | null;
  readonly isActive: boolean;
  readonly _count?: { readonly redemptions: number };
}

export function AdminCouponsPanel({ locale }: { readonly locale: UiLocale }) {
  const dict = getBillingDictionary(locale);
  const [coupons, setCoupons] = useState<AdminCouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [code, setCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [discountType, setDiscountType] = useState<
    "PERCENTAGE_BPS" | "FIXED_BDT_MINOR"
  >("PERCENTAGE_BPS");
  const [discountValue, setDiscountValue] = useState("1000");
  const [restrictedCategory, setRestrictedCategory] = useState("");

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/coupons", { cache: "no-store" });
      const json = (await res.json()) as {
        coupons?: AdminCouponRow[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          json.error?.message ?? "Finance Admin authorization required.",
        );
      }
      setCoupons(json.coupons ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load coupons.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadCoupons();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadCoupons]);

  async function handleCreateCoupon(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        code: code.trim().toUpperCase(),
        displayName: displayName.trim(),
        discountType,
        validFrom: new Date().toISOString(),
        ...(restrictedCategory ? { restrictedCategory } : {}),
      };
      if (discountType === "PERCENTAGE_BPS") {
        payload.discountBps = Number(discountValue);
      } else {
        payload.discountMinor = discountValue.trim();
      }
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Coupon creation failed.");
      }
      setNotice(`Coupon ${code.trim().toUpperCase()} created.`);
      setCode("");
      setDisplayName("");
      await loadCoupons();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggle(coupon: AdminCouponRow) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/admin/coupons/${encodeURIComponent(coupon.code)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            isActive: !coupon.isActive,
            reason: `Admin toggled ${coupon.code} active=${!coupon.isActive}`,
          }),
        },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Toggle failed.");
      }
      setNotice(`Coupon ${coupon.code} updated.`);
      await loadCoupons();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-[#0F172A]">
        {dict.adminCouponsTitle}
      </h1>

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
          Create Coupon (MFA + Recent Auth Required)
        </h2>
        <form
          onSubmit={handleCreateCoupon}
          className="mt-4 grid gap-4 sm:grid-cols-3"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Code
            </label>
            <input
              required
              minLength={3}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="WELCOME10"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Display Name
            </label>
            <input
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Welcome 10% Off"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Category Restriction
            </label>
            <select
              value={restrictedCategory}
              onChange={(e) => setRestrictedCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Any Category</option>
              <option value="PATIENT">PATIENT</option>
              <option value="DOCTOR">DOCTOR</option>
              <option value="ENTERPRISE">ENTERPRISE</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Discount Type
            </label>
            <select
              value={discountType}
              onChange={(e) =>
                setDiscountType(
                  e.target.value as "PERCENTAGE_BPS" | "FIXED_BDT_MINOR",
                )
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="PERCENTAGE_BPS">Percentage (BPS, 1000=10%)</option>
              <option value="FIXED_BDT_MINOR">Fixed BDT Paisa</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Value
            </label>
            <input
              required
              pattern="^[1-9][0-9]*$"
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              Create Coupon
            </button>
          </div>
        </form>
      </section>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.loadingText}
        </div>
      ) : coupons.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.emptyText}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Discount</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Redemptions</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {coupons.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono font-bold text-[#0F172A]">
                    {c.code}
                  </td>
                  <td className="px-4 py-3">
                    {c.discountType === "PERCENTAGE_BPS"
                      ? `${((c.discountBps ?? 0) / 100).toFixed(2)}%`
                      : formatBdtMinorClient(c.discountMinor)}
                  </td>
                  <td className="px-4 py-3">{c.restrictedCategory ?? "ANY"}</td>
                  <td className="px-4 py-3">{c._count?.redemptions ?? 0}</td>
                  <td className="px-4 py-3">
                    {c.isActive ? "ACTIVE" : "INACTIVE"}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggle(c)}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100"
                    >
                      {c.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

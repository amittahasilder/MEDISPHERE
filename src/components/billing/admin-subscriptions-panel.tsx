"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getBillingDictionary } from "@/lib/i18n/billing-messages";

interface AdminSubRow {
  readonly id: string;
  readonly category: string;
  readonly status: string;
  readonly billingInterval: string;
  readonly plan: { readonly code: string; readonly displayName: string };
  readonly ownerUser: { readonly email: string; readonly name: string } | null;
  readonly ownerOrganization: { readonly name: string } | null;
  readonly updatedAt: string;
}

export function AdminSubscriptionsPanel({
  locale,
}: {
  readonly locale: UiLocale;
}) {
  const dict = getBillingDictionary(locale);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<AdminSubRow[]>([]);

  const loadSubs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (category) qs.set("category", category);
      if (status) qs.set("status", status);
      const res = await fetch(
        `/api/admin/subscriptions${qs.toString() ? `?${qs.toString()}` : ""}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as {
        subscriptions?: AdminSubRow[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          json.error?.message ?? "Finance Admin authorization required.",
        );
      }
      setRows(json.subscriptions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  }, [category, status]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadSubs();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadSubs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-[#0F172A]">
          {dict.adminSubTitle}
        </h1>
        <div className="flex flex-wrap gap-2 text-xs">
          <Link
            href="/admin/plans"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
          >
            Plans
          </Link>
          <Link
            href="/admin/coupons"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700"
          >
            Coupons
          </Link>
          <Link
            href="/admin/billing"
            className="rounded-lg bg-[#0D9488] px-3 py-1.5 font-semibold text-white"
          >
            Billing & Ledger
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="">All Categories</option>
          <option value="PATIENT">PATIENT</option>
          <option value="DOCTOR">DOCTOR</option>
          <option value="ENTERPRISE">ENTERPRISE</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="TRIALING">TRIALING</option>
          <option value="INCOMPLETE">INCOMPLETE</option>
          <option value="PAST_DUE">PAST_DUE</option>
          <option value="CANCELED">CANCELED</option>
          <option value="EXPIRED">EXPIRED</option>
        </select>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
        >
          {dict.errorPrefix} {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.loadingText}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.emptyText}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3">Owner</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Interval</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-medium">
                    {s.ownerOrganization?.name ??
                      s.ownerUser?.email ??
                      s.id.slice(0, 8)}
                  </td>
                  <td className="px-4 py-3">{s.category}</td>
                  <td className="px-4 py-3">{s.plan.displayName}</td>
                  <td className="px-4 py-3">{s.billingInterval}</td>
                  <td className="px-4 py-3 font-semibold text-[#0D9488]">
                    {s.status}
                  </td>
                  <td className="px-4 py-3">{s.updatedAt.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";

interface OrgOverviewResponse {
  readonly organization: {
    readonly id: string;
    readonly name: string;
    readonly type: string;
    readonly status: string;
    readonly _count: {
      readonly members: number;
      readonly branches: number;
    };
  } | null;
  readonly subscription: {
    readonly subscriptionId: string | null;
    readonly effectiveStatus: string;
    readonly effectiveTierCode: string | null;
    readonly restrictedWorkspaceRecoveryMode: boolean;
  };
  readonly entitlements: {
    readonly features: Record<
      string,
      { readonly allowed: boolean; readonly limit: string | null }
    >;
  };
  readonly invoices: ReadonlyArray<{
    readonly id: string;
    readonly invoiceNumber: string;
    readonly status: string;
    readonly totalPayableMinor: string;
  }>;
  readonly quotationRequests: ReadonlyArray<{
    readonly id: string;
    readonly quoteReference: string;
    readonly createdAt: string;
  }>;
}

export function OrganizationSubscriptionPanel({
  locale,
}: {
  readonly locale: UiLocale;
}) {
  const dict = getBillingDictionary(locale);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [overview, setOverview] = useState<OrgOverviewResponse | null>(null);
  const [interval, setInterval] = useState<"MONTHLY" | "ANNUAL">("MONTHLY");
  const [targetPlan, setTargetPlan] = useState<
    "ENTERPRISE_STARTER" | "ENTERPRISE_BUSINESS"
  >("ENTERPRISE_STARTER");
  const [busy, setBusy] = useState(false);

  const loadOrg = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/organization/subscription", {
        cache: "no-store",
      });
      const json = (await res.json()) as OrgOverviewResponse & {
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          json.error?.message ??
            "Select an active verified organization workspace first.",
        );
      }
      setOverview(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadOrg();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadOrg]);

  async function requestOrgPlan(action: "START_TRIAL" | "REQUEST_PAID") {
    if (!overview?.organization) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          category: "ENTERPRISE",
          organizationId: overview.organization.id,
          planCode: targetPlan,
          billingInterval: interval,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Request failed.");
      }
      setNotice(
        action === "START_TRIAL"
          ? "Enterprise trial started for your organization."
          : "Enterprise paid plan checkout request recorded (pending verified payment confirmation).",
      );
      await loadOrg();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  const staffLimit = Number(
    overview?.entitlements.features["ORG_STAFF_SEAT_LIMIT"]?.limit ?? "0",
  );
  const branchLimit = Number(
    overview?.entitlements.features["ORG_BRANCH_LIMIT"]?.limit ?? "0",
  );
  const activeMembers = overview?.organization?._count.members ?? 0;
  const activeBranches = overview?.organization?._count.branches ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">
            {dict.orgSubTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            {overview?.organization
              ? `${overview.organization.name} (${overview.organization.type})`
              : dict.liveDisabledNotice}
          </p>
        </div>
        <Link
          href="/pricing/enterprise"
          className="rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-[#0D9488]"
        >
          {dict.requestQuoteCta}
        </Link>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
        >
          {dict.errorPrefix} {error}{" "}
          <Link href="/account/workspaces" className="font-semibold underline">
            Switch Workspace
          </Link>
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
      ) : overview ? (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs text-slate-500">Status / Tier</p>
              <p className="mt-2 text-lg font-bold text-[#0F172A]">
                {overview.subscription.effectiveTierCode ?? "RESTRICTED"} ·{" "}
                <span className="text-[#0D9488]">
                  {overview.subscription.effectiveStatus}
                </span>
              </p>
              {overview.subscription.restrictedWorkspaceRecoveryMode && (
                <p className="mt-1 text-[11px] text-amber-700">
                  Recovery mode: existing records preserved; new resource creation requires an active plan.
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs text-slate-500">Staff Seats</p>
              <p className="mt-2 text-lg font-bold text-[#0F172A]">
                {activeMembers} / {staffLimit || "Contract"}
              </p>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#0D9488]"
                  style={{
                    width: `${staffLimit > 0 ? Math.min(100, Math.round((activeMembers / staffLimit) * 100)) : 0}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-xs text-slate-500">Active Branches</p>
              <p className="mt-2 text-lg font-bold text-[#0F172A]">
                {activeBranches} / {branchLimit || "Contract"}
              </p>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#2563EB]"
                  style={{
                    width: `${branchLimit > 0 ? Math.min(100, Math.round((activeBranches / branchLimit) * 100)) : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <h2 className="text-base font-bold text-[#0F172A]">
              {locale === "bn"
                ? "এন্টারপ্রাইজ প্ল্যান পরিচালনা"
                : "Manage Enterprise Plan"}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={targetPlan}
                onChange={(e) =>
                  setTargetPlan(
                    e.target.value as
                      | "ENTERPRISE_STARTER"
                      | "ENTERPRISE_BUSINESS",
                  )
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="ENTERPRISE_STARTER">
                  Enterprise Starter (BDT 2,999/mo dev)
                </option>
                <option value="ENTERPRISE_BUSINESS">
                  Enterprise Business (BDT 7,999/mo dev)
                </option>
              </select>
              <select
                value={interval}
                onChange={(e) =>
                  setInterval(e.target.value as "MONTHLY" | "ANNUAL")
                }
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="MONTHLY">{dict.monthlyLabel}</option>
                <option value="ANNUAL">{dict.annualLabel}</option>
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() => requestOrgPlan("START_TRIAL")}
                className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Start Trial
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => requestOrgPlan("REQUEST_PAID")}
                className="rounded-lg bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                Request Paid Plan
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-bold text-[#0F172A]">
              Organization Invoices
            </h2>
            {overview.invoices.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">{dict.emptyText}</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 text-xs">
                {overview.invoices.map((inv) => (
                  <li key={inv.id} className="flex justify-between py-2">
                    <span className="font-mono font-semibold">
                      {inv.invoiceNumber}
                    </span>
                    <span>
                      {formatBdtMinorClient(inv.totalPayableMinor)} ·{" "}
                      {inv.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

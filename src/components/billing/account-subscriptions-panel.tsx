"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";
import type { PublicCatalogPlan } from "./pricing-catalog-view";

interface CategoryBundle {
  readonly subscription: {
    readonly subscriptionId: string | null;
    readonly effectiveStatus: string;
    readonly effectiveTierCode: string | null;
    readonly persistedStatus: string | null;
    readonly freeFallbackActive: boolean;
    readonly cancelAtPeriodEnd?: boolean;
    readonly currentPeriodEndIso?: string | null;
  };
  readonly entitlements: {
    readonly effectiveTierCode: string | null;
    readonly features: Record<
      string,
      {
        readonly allowed: boolean;
        readonly limit: string | null;
      }
    >;
  };
  readonly usage: {
    readonly metricKey: string;
    readonly usedUnits: string;
    readonly limitUnits: string | null;
    readonly remainingUnits: string | null;
  };
}

interface AccountSubscriptionsPanelProps {
  readonly locale: UiLocale;
}

export function AccountSubscriptionsPanel({
  locale,
}: AccountSubscriptionsPanelProps) {
  const dict = getBillingDictionary(locale);
  const [activeCategory, setActiveCategory] = useState<"PATIENT" | "DOCTOR">(
    "PATIENT",
  );
  const [interval, setInterval] = useState<"MONTHLY" | "ANNUAL">("MONTHLY");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [patientBundle, setPatientBundle] = useState<CategoryBundle | null>(
    null,
  );
  const [doctorBundle, setDoctorBundle] = useState<CategoryBundle | null>(null);
  const [catalog, setCatalog] = useState<PublicCatalogPlan[]>([]);

  const [selectedPlanCode, setSelectedPlanCode] = useState("PATIENT_PLUS");
  const [couponCode, setCouponCode] = useState("");
  const [couponResult, setCouponResult] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{
    readonly targetPlanName: string;
    readonly baseChargeFormatted?: string;
    readonly prorationCreditFormatted?: string;
    readonly couponDiscountFormatted?: string;
    readonly totalPayableFormatted?: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [subRes, catRes] = await Promise.all([
        fetch("/api/subscriptions", { cache: "no-store" }),
        fetch("/api/subscriptions/catalog", { cache: "no-store" }),
      ]);
      const subJson = (await subRes.json()) as {
        patient?: CategoryBundle;
        doctor?: CategoryBundle;
        error?: { message?: string };
      };
      if (!subRes.ok) {
        throw new Error(
          subJson.error?.message ?? "Failed to load subscriptions.",
        );
      }
      const catJson = (await catRes.json()) as { plans?: PublicCatalogPlan[] };
      setPatientBundle(subJson.patient ?? null);
      setDoctorBundle(subJson.doctor ?? null);
      setCatalog(catJson.plans ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unexpected error.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        void loadAll();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadAll]);

  const currentBundle =
    activeCategory === "PATIENT" ? patientBundle : doctorBundle;
  const categoryPlans = catalog.filter((p) => p.category === activeCategory);

  async function runAction(
    url: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Action failed.");
      }
      setNotice(successMsg);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleValidateCoupon() {
    if (!couponCode.trim()) return;
    setBusy(true);
    setCouponResult(null);
    setError(null);
    try {
      const res = await fetch("/api/subscriptions/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: couponCode.trim(),
          category: activeCategory,
          planCode: selectedPlanCode,
          billingInterval: interval,
        }),
      });
      const json = (await res.json()) as {
        coupon?: {
          code: string;
          discountAmountMinor: string;
          finalAmountMinor: string;
        };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Invalid coupon.");
      }
      setCouponResult(
        `${json.coupon?.code}: -${formatBdtMinorClient(json.coupon?.discountAmountMinor)} (Payable: ${formatBdtMinorClient(json.coupon?.finalAmountMinor)})`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Coupon check failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePreviewProration() {
    setBusy(true);
    setPreviewData(null);
    setError(null);
    try {
      const res = await fetch("/api/subscriptions/proration-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: activeCategory,
          targetPlanCode: selectedPlanCode,
          targetBillingInterval: interval,
          ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        preview?: typeof previewData;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Proration preview failed.");
      }
      setPreviewData(json.preview ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Preview failed.");
    } finally {
      setBusy(false);
    }
  }

  const usedNum = Number(currentBundle?.usage.usedUnits ?? "0");
  const limitNum = currentBundle?.usage.limitUnits
    ? Number(currentBundle.usage.limitUnits)
    : 0;
  const usagePct =
    limitNum > 0 ? Math.min(100, Math.round((usedNum / limitNum) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0F172A]">
            {dict.accountSubTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            {dict.liveDisabledNotice}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/account/billing"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {dict.accountBillingTitle}
          </Link>
          <Link
            href="/account/invoices"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {dict.accountInvoicesTitle}
          </Link>
        </div>
      </div>

      {/* Independent Patient / Doctor Category Tabs */}
      <div className="flex gap-2">
        {(["PATIENT", "DOCTOR"] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => {
              setActiveCategory(cat);
              setSelectedPlanCode(
                cat === "PATIENT" ? "PATIENT_PLUS" : "DOCTOR_PRO",
              );
              setPreviewData(null);
              setCouponResult(null);
            }}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
              activeCategory === cat
                ? "bg-[#0D9488] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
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
          {/* Current Status + Usage Progress */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  {locale === "bn" ? "বর্তমান সাবস্ক্রিপশন" : "Current Status"}
                </h2>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-[#0D9488]">
                  {currentBundle?.subscription.effectiveStatus ?? "NONE"}
                </span>
              </div>
              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500">
                    {locale === "bn" ? "কার্যকর টিয়ার" : "Effective Tier"}
                  </dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {currentBundle?.subscription.effectiveTierCode ?? "FREE"}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">
                    {locale === "bn" ? "ফ্রি ফলব্যাক" : "Free Fallback"}
                  </dt>
                  <dd className="font-medium text-slate-700">
                    {currentBundle?.subscription.freeFallbackActive
                      ? "Active"
                      : "No"}
                  </dd>
                </div>
                {currentBundle?.subscription.currentPeriodEndIso && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">
                      {locale === "bn" ? "মেয়াদ শেষ (UTC)" : "Period End (UTC)"}
                    </dt>
                    <dd className="font-medium text-slate-700">
                      {currentBundle.subscription.currentPeriodEndIso.slice(
                        0,
                        10,
                      )}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Lifecycle Quick Controls */}
              <div className="mt-5 flex flex-wrap gap-2">
                {!currentBundle?.subscription.subscriptionId && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        "/api/subscriptions",
                        {
                          action: "ACTIVATE_FREE",
                          category: activeCategory,
                          billingInterval: interval,
                        },
                        "Free subscription activated.",
                      )
                    }
                    className="rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                  >
                    {locale === "bn" ? "ফ্রি প্ল্যান চালু করুন" : "Activate Free"}
                  </button>
                )}

                {currentBundle?.subscription.subscriptionId && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          "/api/subscriptions/cancel",
                          {
                            category: activeCategory,
                            subscriptionId:
                              currentBundle.subscription.subscriptionId,
                            cancelImmediately: false,
                            reason: "User requested end-of-period cancellation",
                          },
                          "Cancellation scheduled at period end.",
                        )
                      }
                      className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      {locale === "bn"
                        ? "মেয়াদ শেষে বাতিল"
                        : "Cancel at Period End"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          "/api/subscriptions/reactivate",
                          {
                            category: activeCategory,
                            subscriptionId:
                              currentBundle.subscription.subscriptionId,
                          },
                          "Subscription reactivated.",
                        )
                      }
                      className="rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0D9488] hover:bg-teal-50 disabled:opacity-50"
                    >
                      {locale === "bn" ? "পুনরায় সক্রিয় করুন" : "Reactivate"}
                    </button>
                  </>
                )}
              </div>
            </section>

            {/* Usage Meter Card */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-bold text-[#0F172A]">
                {locale === "bn"
                  ? "মাসিক ব্যবহার ও কোটা"
                  : "Monthly Usage & Quota"}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {currentBundle?.usage.metricKey ?? "AI_USAGE_QUOTA"}
              </p>
              <div className="mt-4">
                <div className="flex justify-between text-xs font-medium text-slate-700">
                  <span>
                    {usedNum} / {limitNum}
                  </span>
                  <span>{usagePct}%</span>
                </div>
                <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#0D9488] transition-all"
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
                <p className="mt-2 text-[11px] text-slate-500">
                  {locale === "bn"
                    ? "কোটা কমার্শিয়াল সীমা ট্র্যাক করে; ক্লিনিক্যাল AI বর্তমানে নিষ্ক্রিয়।"
                    : "Tracks commercial entitlement capacity only; Clinical AI remains disabled."}
                </p>
              </div>
            </section>
          </div>

          {/* Plan Selection, Coupon, Proration Preview, Trial & Upgrade/Downgrade */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-[#0F172A]">
                {locale === "bn"
                  ? "প্ল্যান পরিবর্তন, ট্রায়াল ও প্রোরেশন প্রিভিউ"
                  : "Plan Change, Trial & Proration Preview"}
              </h2>
              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-xs">
                {(["MONTHLY", "ANNUAL"] as const).map((intv) => (
                  <button
                    key={intv}
                    type="button"
                    onClick={() => setInterval(intv)}
                    className={`rounded-md px-3 py-1 font-semibold ${
                      interval === intv
                        ? "bg-[#0F172A] text-white"
                        : "text-slate-600"
                    }`}
                  >
                    {intv === "MONTHLY" ? dict.monthlyLabel : dict.annualLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "টার্গেট প্ল্যান" : "Target Plan"}
                </label>
                <select
                  value={selectedPlanCode}
                  onChange={(e) => setSelectedPlanCode(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {categoryPlans.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.displayName} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "কুপন কোড (ঐচ্ছিক)" : "Coupon Code (optional)"}
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="SAVE10"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                  />
                  <button
                    type="button"
                    disabled={busy || !couponCode.trim()}
                    onClick={handleValidateCoupon}
                    className="shrink-0 rounded-lg border border-[#2563EB] px-3 py-2 text-xs font-semibold text-[#2563EB] hover:bg-blue-50 disabled:opacity-50"
                  >
                    {locale === "bn" ? "যাচাই" : "Validate"}
                  </button>
                </div>
                {couponResult && (
                  <p className="mt-1 text-xs text-emerald-700">{couponResult}</p>
                )}
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePreviewProration}
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-slate-100 disabled:opacity-50"
                >
                  {locale === "bn" ? "প্রোরেশন প্রিভিউ দেখুন" : "Preview Proration"}
                </button>
              </div>
            </div>

            {previewData && (
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-4 text-xs">
                <p className="font-semibold text-[#0F172A]">
                  {previewData.targetPlanName}
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-4">
                  <div>
                    <span className="text-slate-500">Base:</span>{" "}
                    <strong>{previewData.baseChargeFormatted ?? "—"}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Proration Credit:</span>{" "}
                    <strong>{previewData.prorationCreditFormatted ?? "—"}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Coupon:</span>{" "}
                    <strong>{previewData.couponDiscountFormatted ?? "—"}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Total Payable:</span>{" "}
                    <strong className="text-[#0D9488]">
                      {previewData.totalPayableFormatted ?? "—"}
                    </strong>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    "/api/subscriptions",
                    {
                      action: "START_TRIAL",
                      category: activeCategory,
                      planCode: selectedPlanCode,
                      billingInterval: interval,
                    },
                    "Trial subscription started.",
                  )
                }
                className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {locale === "bn" ? "ট্রায়াল শুরু করুন" : "Start Trial"}
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(
                    "/api/subscriptions",
                    {
                      action: "REQUEST_PAID",
                      category: activeCategory,
                      planCode: selectedPlanCode,
                      billingInterval: interval,
                    },
                    "Paid upgrade request created (remains pending until verified payment confirmation). Go to Invoices to issue an invoice.",
                  )
                }
                className="rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {locale === "bn"
                  ? "পেইড প্ল্যান অনুরোধ করুন"
                  : "Request Paid Plan / Upgrade"}
              </button>

              {currentBundle?.subscription.subscriptionId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      "/api/subscriptions/downgrade",
                      {
                        category: activeCategory,
                        subscriptionId:
                          currentBundle.subscription.subscriptionId,
                        targetPlanCode: selectedPlanCode,
                        targetBillingInterval: interval,
                      },
                      "End-of-period downgrade scheduled.",
                    )
                  }
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {locale === "bn" ? "ডাউনগ্রেড শিডিউল করুন" : "Schedule Downgrade"}
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

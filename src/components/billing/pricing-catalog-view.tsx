"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  formatBdtMinorClient,
  getBillingDictionary,
} from "@/lib/i18n/billing-messages";

export interface PublicCatalogPrice {
  readonly id: string;
  readonly billingInterval: "MONTHLY" | "ANNUAL";
  readonly pricingMode: "FREE" | "FIXED" | "CUSTOM_QUOTE";
  readonly unitAmountMinor: string | null;
  readonly formattedAmount: string;
  readonly currency: string;
  readonly version: number;
}

export interface PublicCatalogEntitlement {
  readonly featureKey: string;
  readonly valueType: "BOOLEAN" | "INTEGER" | "UNLIMITED";
  readonly boolValue: boolean | null;
  readonly intLimit: string | null;
}

export interface PublicCatalogPlan {
  readonly id: string;
  readonly code: string;
  readonly category: "PATIENT" | "DOCTOR" | "ENTERPRISE";
  readonly tierCode: string;
  readonly displayName: string;
  readonly description: string;
  readonly sortOrder: number;
  readonly trialEligible: boolean;
  readonly defaultTrialDays: number;
  readonly prices: readonly PublicCatalogPrice[];
  readonly entitlements: readonly PublicCatalogEntitlement[];
}

interface PricingCatalogViewProps {
  readonly locale: UiLocale;
  readonly isAuthenticated: boolean;
  readonly lockedCategory?: "PATIENT" | "DOCTOR" | "ENTERPRISE";
  readonly initialPlans?: readonly PublicCatalogPlan[];
}

const FEATURE_LABELS: Record<string, { en: string; bn: string }> = {
  AI_USAGE_QUOTA: {
    en: "Monthly AI Quota (disabled while CLINICAL_AI_ENABLED=false)",
    bn: "মাসিক AI কোটা (ক্লিনিক্যাল AI বর্তমানে নিষ্ক্রিয়)",
  },
  PATIENT_FAMILY_WORKSPACE: {
    en: "Family Workspace & Profiles",
    bn: "ফ্যামিলি ওয়ার্কস্পেস ও প্রোফাইল",
  },
  PATIENT_FAMILY_WELLNESS_TOOLS: {
    en: "Family Wellness Tools",
    bn: "ফ্যামিলি ওয়েলনেস টুলস",
  },
  PATIENT_ENHANCED_REMINDERS: {
    en: "Enhanced Medication Reminders",
    bn: "উন্নত রিমাইন্ডার সিস্টেম",
  },
  PATIENT_PRIORITY_SUPPORT: {
    en: "Priority Patient Support",
    bn: "অগ্রাধিকারমূলক রোগী সহায়তা",
  },
  DOCTOR_PRACTICE_ANALYTICS: {
    en: "Practice Analytics",
    bn: "প্র্যাকটিস অ্যানালিটিক্স",
  },
  DOCTOR_MULTI_CHAMBER_SCHEDULING: {
    en: "Multi-Chamber Scheduling",
    bn: "মাল্টি-চেম্বার শিডিউলিং",
  },
  DOCTOR_PRIORITY_DIRECTORY_TOOLS: {
    en: "Priority Directory Tools",
    bn: "প্রায়োরিটি ডিরেক্টরি টুলস",
  },
  ORG_STAFF_SEAT_LIMIT: {
    en: "Active Staff Seat Limit",
    bn: "সক্রিয় স্টাফ সিট সীমা",
  },
  ORG_BRANCH_LIMIT: {
    en: "Active Branch Limit",
    bn: "সক্রিয় শাখা সীমা",
  },
  ORG_ROLE_BASED_TEAM_WORKSPACES: {
    en: "Role-Based Team Workspaces",
    bn: "রোল-ভিত্তিক টিম ওয়ার্কস্পেস",
  },
  ORG_MULTI_BRANCH_MANAGEMENT: {
    en: "Multi-Branch Management",
    bn: "মাল্টি-ব্রাঞ্চ ব্যবস্থাপনা",
  },
  ORG_ADVANCED_ANALYTICS: {
    en: "Advanced Organization Analytics",
    bn: "উন্নত অর্গানাইজেশন অ্যানালিটিক্স",
  },
  ORG_PREMIUM_REPORTING: {
    en: "Premium Reporting",
    bn: "প্রিমিয়াম রিপোর্টিং",
  },
  ORG_CUSTOM_BRANDING: {
    en: "Organization Branding",
    bn: "অর্গানাইজেশন ব্র্যান্ডিং",
  },
  ORG_INTEGRATION_QUOTA: {
    en: "Monthly Integration Quota",
    bn: "মাসিক ইন্টিগ্রেশন কোটা",
  },
  ORG_ENTERPRISE_AUDIT_EXPORT: {
    en: "Enterprise Audit Export",
    bn: "এন্টারপ্রাইজ অডিট এক্সপোর্ট",
  },
  PRIORITY_SUPPORT: {
    en: "Priority Support",
    bn: "অগ্রাধিকারমূলক সাপোর্ট",
  },
};

function formatEntitlementCell(
  ent: PublicCatalogEntitlement | undefined,
  locale: UiLocale,
): string {
  if (!ent) return "—";
  if (ent.valueType === "BOOLEAN") {
    return ent.boolValue
      ? locale === "bn"
        ? "সক্রিয়"
        : "Included"
      : "—";
  }
  if (ent.valueType === "UNLIMITED") {
    return locale === "bn" ? "কাস্টম চুক্তি" : "Contract";
  }
  if (ent.intLimit === null) {
    return locale === "bn" ? "কাস্টম চুক্তি" : "Contract-configured";
  }
  return ent.intLimit;
}

export function PricingCatalogView({
  locale,
  isAuthenticated,
  lockedCategory,
  initialPlans,
}: PricingCatalogViewProps) {
  const dict = getBillingDictionary(locale);
  const [interval, setInterval] = useState<"MONTHLY" | "ANNUAL">("MONTHLY");
  const [plans, setPlans] = useState<readonly PublicCatalogPlan[]>(
    initialPlans ?? [],
  );
  const [loading, setLoading] = useState<boolean>(!initialPlans?.length);
  const [error, setError] = useState<string | null>(null);

  // Enterprise quotation request state
  const [quoteOrgName, setQuoteOrgName] = useState("");
  const [quoteContactName, setQuoteContactName] = useState("");
  const [quoteEmail, setQuoteEmail] = useState("");
  const [quotePhone, setQuotePhone] = useState("");
  const [quoteSeats, setQuoteSeats] = useState("50");
  const [quoteBranches, setQuoteBranches] = useState("5");
  const [quoteNotes, setQuoteNotes] = useState("");
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);
  const [quoteSuccessRef, setQuoteSuccessRef] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPlans && initialPlans.length > 0) return;
    let active = true;
    async function loadCatalog() {
      setLoading(true);
      setError(null);
      try {
        const qs = lockedCategory ? `?category=${lockedCategory}` : "";
        const res = await fetch(`/api/subscriptions/catalog${qs}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as {
          plans?: PublicCatalogPlan[];
          error?: { message?: string };
        };
        if (!res.ok) {
          throw new Error(data.error?.message ?? "Failed to load plan catalog.");
        }
        if (active) {
          setPlans(data.plans ?? []);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Unexpected error.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadCatalog();
    return () => {
      active = false;
    };
  }, [initialPlans, lockedCategory]);

  const grouped = useMemo(() => {
    const categories: Array<"PATIENT" | "DOCTOR" | "ENTERPRISE"> =
      lockedCategory ? [lockedCategory] : ["PATIENT", "DOCTOR", "ENTERPRISE"];
    return categories.map((cat) => ({
      category: cat,
      plans: plans
        .filter((p) => p.category === cat)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    }));
  }, [plans, lockedCategory]);

  async function handleEnterpriseQuoteSubmit(
    e: React.FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault();
    setQuoteSubmitting(true);
    setQuoteError(null);
    setQuoteSuccessRef(null);
    try {
      const res = await fetch("/api/subscriptions/enterprise-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationName: quoteOrgName,
          contactName: quoteContactName,
          contactEmail: quoteEmail,
          ...(quotePhone.trim() ? { contactPhone: quotePhone.trim() } : {}),
          estimatedStaffSeats: Number(quoteSeats),
          estimatedBranches: Number(quoteBranches),
          preferredBillingInterval: interval,
          ...(quoteNotes.trim() ? { requirementsNote: quoteNotes.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        quotation?: { quoteReference: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(
          json.error?.message ?? "Unable to submit quotation request.",
        );
      }
      setQuoteSuccessRef(json.quotation?.quoteReference ?? "SUBMITTED");
      setQuoteOrgName("");
      setQuoteNotes("");
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setQuoteSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="rounded-2xl border border-teal-200 bg-gradient-to-br from-[#0F172A] via-slate-900 to-[#0D9488] p-8 text-white shadow-sm">
        <span className="inline-flex items-center rounded-full bg-white/10 px-3 py-1 text-xs font-medium tracking-wide text-teal-100">
          {dict.pricingHeroBadge}
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
          {dict.pricingTitle}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-200 sm:text-base">
          {dict.pricingSubtitle}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          {/* Category Navigation Tabs */}
          <nav
            aria-label="Subscription categories"
            className="flex flex-wrap gap-2"
          >
            {[
              { href: "/pricing", label: dict.allCategories, active: !lockedCategory },
              {
                href: "/pricing/patients",
                label: dict.patientCategory,
                active: lockedCategory === "PATIENT",
              },
              {
                href: "/pricing/doctors",
                label: dict.doctorCategory,
                active: lockedCategory === "DOCTOR",
              },
              {
                href: "/pricing/enterprise",
                label: dict.enterpriseCategory,
                active: lockedCategory === "ENTERPRISE",
              },
            ].map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
                  tab.active
                    ? "bg-[#0D9488] text-white shadow-sm"
                    : "bg-white/10 text-slate-100 hover:bg-white/20"
                }`}
              >
                {tab.label}
              </Link>
            ))}
          </nav>

          {/* Monthly / Annual Billing Toggle */}
          <div
            role="group"
            aria-label="Billing interval toggle"
            className="inline-flex items-center rounded-xl bg-white/10 p-1"
          >
            <button
              type="button"
              onClick={() => setInterval("MONTHLY")}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
                interval === "MONTHLY"
                  ? "bg-white text-[#0F172A] shadow-sm"
                  : "text-slate-100 hover:text-white"
              }`}
            >
              {dict.monthlyLabel}
            </button>
            <button
              type="button"
              onClick={() => setInterval("ANNUAL")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                interval === "ANNUAL"
                  ? "bg-white text-[#0F172A] shadow-sm"
                  : "text-slate-100 hover:text-white"
              }`}
            >
              <span>{dict.annualLabel}</span>
              <span className="rounded-full bg-[#10B981]/20 px-2 py-0.5 text-[10px] font-bold text-[#10B981]">
                {dict.annualSaveBadge}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* Honest Development Notice */}
      <div
        role="status"
        className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs leading-5 text-slate-800"
      >
        <strong className="font-semibold text-[#2563EB]">
          {locale === "bn" ? "গুরুত্বপূর্ণ নোট:" : "Important Notice:"}
        </strong>{" "}
        {dict.devPricingNotice}
      </div>

      {loading && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.loadingText}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {dict.errorPrefix} {error}
        </div>
      )}

      {!loading && !error && plans.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {dict.emptyText}
        </div>
      )}

      {/* Category Plan Cards + Feature Matrix */}
      {!loading &&
        !error &&
        grouped.map(({ category, plans: catPlans }) => {
          if (catPlans.length === 0) return null;
          const catTitle =
            category === "PATIENT"
              ? dict.patientCategory
              : category === "DOCTOR"
                ? dict.doctorCategory
                : dict.enterpriseCategory;

          const allFeatureKeys = Array.from(
            new Set(
              catPlans.flatMap((p) => p.entitlements.map((e) => e.featureKey)),
            ),
          );

          return (
            <section key={category} className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-[#0F172A]">
                  {catTitle}{" "}
                  <span className="text-sm font-normal text-slate-500">
                    ({catPlans.length})
                  </span>
                </h2>
                <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-[#0D9488]">
                  {category}
                </span>
              </div>

              <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {catPlans.map((plan) => {
                  const activePrice = plan.prices.find(
                    (p) => p.billingInterval === interval,
                  );
                  const isCustom = activePrice?.pricingMode === "CUSTOM_QUOTE";
                  const isHighlighted =
                    plan.tierCode === "PLUS" ||
                    plan.tierCode === "PRO" ||
                    plan.tierCode === "BUSINESS";

                  const ctaHref =
                    category === "ENTERPRISE"
                      ? isCustom
                        ? "#enterprise-quote-form"
                        : isAuthenticated
                          ? "/organization/subscription"
                          : "/login?next=/organization/subscription"
                      : isAuthenticated
                        ? `/account/subscriptions?category=${category}&plan=${plan.code}`
                        : `/login?next=${encodeURIComponent(`/account/subscriptions?category=${category}&plan=${plan.code}`)}`;

                  return (
                    <article
                      key={plan.code}
                      className={`flex min-w-0 flex-col justify-between rounded-2xl border bg-white p-6 shadow-sm transition ${
                        isHighlighted
                          ? "border-[#0D9488] ring-2 ring-[#0D9488]/15"
                          : "border-slate-200"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wider text-[#0D9488]">
                            {plan.tierCode}
                          </span>
                          {plan.trialEligible && (
                            <span className="rounded-full bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#10B981]">
                              {plan.defaultTrialDays}d{" "}
                              {locale === "bn" ? "ট্রায়াল" : "trial"}
                            </span>
                          )}
                        </div>

                        <h3 className="mt-2 text-lg font-bold text-[#0F172A]">
                          {plan.displayName}
                        </h3>
                        <p className="mt-1.5 text-xs leading-5 text-slate-600">
                          {plan.description}
                        </p>

                        <div className="mt-5 border-t border-slate-100 pt-4">
                          {isCustom ? (
                            <div className="text-2xl font-bold text-[#0F172A]">
                              {dict.customQuoteLabel}
                            </div>
                          ) : (
                            <div className="flex items-baseline gap-1">
                              <span className="text-2xl font-bold text-[#0F172A]">
                                {activePrice
                                  ? formatBdtMinorClient(
                                      activePrice.unitAmountMinor,
                                    )
                                  : "BDT 0.00"}
                              </span>
                              <span className="text-xs text-slate-500">
                                {interval === "MONTHLY"
                                  ? dict.perMonth
                                  : dict.perYear}
                              </span>
                            </div>
                          )}
                          {activePrice && (
                            <p className="mt-1 text-[11px] text-slate-400">
                              {locale === "bn" ? "মূল্য ভার্সন" : "Price version"} v
                              {activePrice.version}
                            </p>
                          )}
                        </div>

                        <ul className="mt-4 space-y-2 text-xs text-slate-700">
                          {plan.entitlements.slice(0, 6).map((ent) => {
                            const lbl = FEATURE_LABELS[ent.featureKey];
                            const val = formatEntitlementCell(ent, locale);
                            return (
                              <li
                                key={ent.featureKey}
                                className="flex items-start justify-between gap-2"
                              >
                                <span>
                                  {lbl
                                    ? locale === "bn"
                                      ? lbl.bn
                                      : lbl.en
                                    : ent.featureKey}
                                </span>
                                <span className="shrink-0 font-semibold text-[#0F172A]">
                                  {val}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>

                      <div className="mt-6">
                        <Link
                          href={ctaHref}
                          className={`block w-full rounded-xl px-4 py-2.5 text-center text-xs font-semibold transition ${
                            isHighlighted
                              ? "bg-[#0D9488] text-white hover:bg-teal-700"
                              : "bg-[#0F172A] text-white hover:bg-slate-800"
                          }`}
                        >
                          {isCustom ? dict.requestQuoteCta : dict.selectPlanCta}
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Feature Comparison Table */}
              {allFeatureKeys.length > 0 && (
                <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-5 py-3">
                    <h3 className="text-sm font-semibold text-[#0F172A]">
                      {dict.featureComparisonTitle} — {catTitle}
                    </h3>
                  </div>
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-5 py-3 font-semibold">
                          {locale === "bn" ? "সুবিধা / কোটা" : "Capability / Quota"}
                        </th>
                        {catPlans.map((p) => (
                          <th key={p.code} className="px-4 py-3 font-semibold">
                            {p.displayName}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allFeatureKeys.map((fk) => {
                        const lbl = FEATURE_LABELS[fk];
                        return (
                          <tr key={fk} className="hover:bg-slate-50/60">
                            <td className="px-5 py-3 font-medium text-slate-700">
                              {lbl
                                ? locale === "bn"
                                  ? lbl.bn
                                  : lbl.en
                                : fk}
                            </td>
                            {catPlans.map((p) => {
                              const ent = p.entitlements.find(
                                (e) => e.featureKey === fk,
                              );
                              return (
                                <td
                                  key={`${p.code}-${fk}`}
                                  className="px-4 py-3 text-slate-800"
                                >
                                  {formatEntitlementCell(ent, locale)}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}

      {/* Enterprise Custom Quotation Request Section */}
      {(!lockedCategory || lockedCategory === "ENTERPRISE") && (
        <section
          id="enterprise-quote-form"
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-[#0F172A]">
            {locale === "bn"
              ? "এন্টারপ্রাইজ কাস্টম কোটেশন অনুরোধ"
              : "Enterprise Custom Quotation Request"}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            {locale === "bn"
              ? "হাসপাতাল, ডায়াগনস্টিক চেইন বা মাল্টি-ব্রাঞ্চ স্বাস্থ্যসেবা প্রতিষ্ঠানের জন্য চুক্তিভিত্তিক সিট ও শাখা কোটা নির্ধারণ করুন।"
              : "Request a tailored contract agreement for hospitals, diagnostic chains, or multi-branch healthcare organizations. Custom plans are never zero-cost self-serve subscriptions."}
          </p>

          {!isAuthenticated ? (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              {locale === "bn"
                ? "কোটেশন অনুরোধ জমা দিতে অনুগ্রহ করে সাইন ইন করুন।"
                : "Please sign in with a verified account to submit an enterprise quotation request."}{" "}
              <Link
                href="/login?next=/pricing/enterprise"
                className="font-semibold text-[#2563EB] underline"
              >
                {locale === "bn" ? "সাইন ইন করুন" : "Sign in"}
              </Link>
            </div>
          ) : (
            <form
              onSubmit={handleEnterpriseQuoteSubmit}
              className="mt-4 grid gap-4 sm:grid-cols-2"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "প্রতিষ্ঠানের নাম" : "Organization Name"}
                </label>
                <input
                  required
                  value={quoteOrgName}
                  onChange={(e) => setQuoteOrgName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Dhaka Specialist Hospital"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "যোগাযোগকারীর নাম" : "Contact Name"}
                </label>
                <input
                  required
                  value={quoteContactName}
                  onChange={(e) => setQuoteContactName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "যোগাযোগ ইমেইল" : "Contact Email"}
                </label>
                <input
                  required
                  type="email"
                  value={quoteEmail}
                  onChange={(e) => setQuoteEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "ফোন (ঐচ্ছিক)" : "Phone (optional)"}
                </label>
                <input
                  value={quotePhone}
                  onChange={(e) => setQuotePhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="+8801XXXXXXXXX"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "আনুমানিক স্টাফ সিট" : "Estimated Staff Seats"}
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  value={quoteSeats}
                  onChange={(e) => setQuoteSeats(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "আনুমানিক শাখা সংখ্যা" : "Estimated Branches"}
                </label>
                <input
                  required
                  type="number"
                  min={1}
                  value={quoteBranches}
                  onChange={(e) => setQuoteBranches(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">
                  {locale === "bn" ? "প্রয়োজনীয়তার বিবরণ" : "Requirements Note"}
                </label>
                <textarea
                  rows={2}
                  value={quoteNotes}
                  onChange={(e) => setQuoteNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {quoteError && (
                <p className="text-xs text-rose-700 sm:col-span-2">
                  {quoteError}
                </p>
              )}
              {quoteSuccessRef && (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 sm:col-span-2">
                  {locale === "bn"
                    ? `কোটেশন অনুরোধ জমা হয়েছে (রেফারেন্স: ${quoteSuccessRef})`
                    : `Enterprise quotation request recorded (Reference: ${quoteSuccessRef}).`}
                </p>
              )}

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={quoteSubmitting}
                  className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {quoteSubmitting
                    ? locale === "bn"
                      ? "জমা দেওয়া হচ্ছে…"
                      : "Submitting…"
                    : dict.requestQuoteCta}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Safety Floor Guarantee */}
      <footer className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-5 py-4 text-xs leading-5 text-emerald-950">
        {dict.clinicalSafetyNote}
      </footer>
    </div>
  );
}

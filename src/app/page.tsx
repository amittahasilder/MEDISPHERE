import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDhakaDateTime } from "@/lib/time";
import { PLATFORM_MODULES } from "@/modules";
import {
  getPlansByCategory,
  type SubscriptionCategory,
} from "@/modules/subscriptions";
import { getServerEnv, isGoogleOAuthConfigured } from "@/platform/config/env";
import { probeDatabaseReadiness } from "@/platform/db/prisma";
import { getEmailDeliveryStatus } from "@/platform/email";
import { getSafetyFlagSnapshot } from "@/platform/feature-flags";

export const dynamic = "force-dynamic";

const SUBSCRIPTION_CATEGORIES: readonly SubscriptionCategory[] = [
  "PATIENT",
  "DOCTOR",
  "ENTERPRISE",
];

export default async function FoundationStatusPage() {
  const env = getServerEnv();
  const dbStatus = await probeDatabaseReadiness();
  const safetyFlags = getSafetyFlagSnapshot(env);
  const emailStatus = getEmailDeliveryStatus(env);
  const googleEnabled = isGoogleOAuthConfigured(env);
  const renderedAtDhaka = formatDhakaDateTime(new Date());

  const dbBadgeLabel =
    dbStatus.status === "ready"
      ? "DB: Ready (PostgreSQL 19)"
      : dbStatus.status === "unavailable"
        ? "DB: Unavailable"
        : "DB: Unconfigured";

  const dbBadgeTone = dbStatus.status === "ready" ? "ok" : "warning";

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <header className="border-b border-slate-200 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wider text-teal-700 uppercase">
              STEP 04 — Enterprise Authentication &amp; Identity
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
              {env.APP_NAME} Engineering Status
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Minimal development shell verifying Next.js App Router, strict
              TypeScript, security boundaries, PostgreSQL RLS readiness, and
              modular monolith structure.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge label="App: Available" tone="ok" />
            <StatusBadge label={dbBadgeLabel} tone={dbBadgeTone} />
          </div>
        </div>
      </header>

      <section
        aria-labelledby="runtime-heading"
        className="mt-6 grid gap-4 md:grid-cols-2"
      >
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2
            id="runtime-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Runtime &amp; Readiness
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Environment</dt>
              <dd className="font-mono text-slate-800">{env.APP_ENV}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Timezone / Currency</dt>
              <dd className="font-mono text-slate-800">
                {env.APP_TIMEZONE} / {env.APP_DEFAULT_CURRENCY}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Rendered (Dhaka)</dt>
              <dd className="font-mono text-slate-800">{renderedAtDhaka}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Database Layer</dt>
              <dd
                className={
                  dbStatus.ready
                    ? "font-mono text-emerald-700"
                    : "font-mono text-amber-800"
                }
              >
                {dbStatus.status}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Email / Google OAuth</dt>
              <dd className="font-mono text-slate-800">
                {emailStatus.mode} / {googleEnabled ? "enabled" : "disabled"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Auth &amp; Account</dt>
              <dd className="flex gap-3">
                <Link href="/login" className="text-teal-700 underline">
                  /login
                </Link>
                <Link href="/register" className="text-teal-700 underline">
                  /register
                </Link>
                <Link href="/account" className="text-teal-700 underline">
                  /account
                </Link>
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Liveness Endpoint</dt>
              <dd>
                <a
                  href="/api/health"
                  className="font-mono text-teal-700 underline hover:text-teal-900"
                >
                  /api/health
                </a>
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Fail-Closed Safety Controls
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            All clinical AI, live medical care, and live payment capabilities
            remain disabled until regulatory, verification, and integration
            gates pass.
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            <li className="flex items-center justify-between">
              <span className="font-mono text-xs text-slate-700">
                CLINICAL_AI_ENABLED
              </span>
              <StatusBadge
                label={safetyFlags.clinicalAiEnabled ? "Enabled" : "Disabled"}
                tone="locked"
              />
            </li>
            <li className="flex items-center justify-between">
              <span className="font-mono text-xs text-slate-700">
                LIVE_MEDICAL_SERVICES_ENABLED
              </span>
              <StatusBadge
                label={
                  safetyFlags.liveMedicalServicesEnabled
                    ? "Enabled"
                    : "Disabled"
                }
                tone="locked"
              />
            </li>
            <li className="flex items-center justify-between">
              <span className="font-mono text-xs text-slate-700">
                LIVE_PAYMENTS_ENABLED
              </span>
              <StatusBadge
                label={safetyFlags.livePaymentsEnabled ? "Enabled" : "Disabled"}
                tone="locked"
              />
            </li>
          </ul>
        </div>
      </section>

      <section aria-labelledby="subscription-heading" className="mt-6">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="subscription-heading"
              className="text-sm font-semibold text-slate-900"
            >
              Three-Category Subscription Foundation
            </h2>
            <StatusBadge
              label="Dev Placeholder Pricing — Payments Disabled"
              tone="neutral"
            />
          </div>
          <p className="mt-1 text-xs text-slate-600">
            One centralized billing and entitlement architecture supporting
            independent individual and organization subscriptions. Purchases
            never grant clinical permissions or doctor verification, and
            expiration never blocks essential safety features or lawful record
            access.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {SUBSCRIPTION_CATEGORIES.map((category) => {
              const plans = getPlansByCategory(category);
              return (
                <div
                  key={category}
                  className="rounded-md border border-slate-200 bg-slate-50 p-3.5"
                >
                  <h3 className="text-xs font-semibold tracking-wide text-slate-800 uppercase">
                    {category}
                  </h3>
                  <ul className="mt-2 space-y-1 text-xs text-slate-700">
                    {plans.map((plan) => (
                      <li key={plan.code} className="flex justify-between">
                        <span>{plan.displayName}</span>
                        <span className="font-mono text-slate-500">
                          {plan.tier}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section aria-labelledby="modules-heading" className="mt-6">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2
            id="modules-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Modular Monolith Boundaries ({PLATFORM_MODULES.length} Domains)
          </h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PLATFORM_MODULES.map((mod) => (
              <div
                key={mod.id}
                className="flex items-center justify-between rounded border border-slate-200 px-3 py-2 text-xs"
              >
                <span className="font-medium text-slate-800">{mod.name}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {mod.status === "disabled_by_safety_gate"
                    ? "gated"
                    : "boundary"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

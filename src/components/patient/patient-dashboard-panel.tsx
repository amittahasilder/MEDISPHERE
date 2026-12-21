"use client";

import Link from "next/link";
import {
  ArrowRight,
  Baby,
  CheckCircle2,
  CreditCard,
  HeartPulse,
  PhoneCall,
  ShieldCheck,
  User,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  fetchActiveConsents,
  fetchBaselineHealth,
  fetchEmergencyContacts,
  fetchMyDependents,
  fetchMyPatientProfile,
  fetchPatientSubscriptionSummary,
  isAbortError,
  type BaselineHealthSummaryDto,
  type ConsentGrantSummaryDto,
  type DependentSummaryDto,
  type EmergencyContactDto,
  type MyPatientProfilePayload,
  type SubscriptionOverviewDto,
} from "@/lib/api/patient-client";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

interface DashboardState {
  readonly profile: MyPatientProfilePayload | null;
  readonly baseline: BaselineHealthSummaryDto | null;
  readonly contacts: readonly EmergencyContactDto[];
  readonly dependents: readonly DependentSummaryDto[];
  readonly consents: readonly ConsentGrantSummaryDto[];
  readonly subscription: SubscriptionOverviewDto | null;
}

export function PatientDashboardPanel() {
  const { messages, actorName, formatApiError } = usePatientShell();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<DashboardState>({
    profile: null,
    baseline: null,
    contacts: [],
    dependents: [],
    consents: [],
    subscription: null,
  });

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const [profile, dependents, subscription] = await Promise.all([
          fetchMyPatientProfile(signal),
          fetchMyDependents(signal),
          fetchPatientSubscriptionSummary(signal),
        ]);

        if (!profile) {
          setData({
            profile: null,
            baseline: null,
            contacts: [],
            dependents,
            consents: [],
            subscription,
          });
          setError(null);
          return;
        }

        const patientId = profile.profile.id;
        const [baseline, contactsRes, consents] = await Promise.all([
          fetchBaselineHealth(patientId, signal).catch(() => null),
          fetchEmergencyContacts(patientId, signal).catch(() => ({
            contacts: [],
            maxContacts: 5,
          })),
          fetchActiveConsents(patientId, signal).catch(() => []),
        ]);

        setData({
          profile,
          baseline,
          contacts: contactsRes.contacts,
          dependents,
          consents,
          subscription,
        });
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(formatApiError(err));
      } finally {
        setLoading(false);
      }
    },
    [formatApiError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void load(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [load]);

  if (loading) {
    return <PageSkeleton />;
  }

  const d = messages.dashboard;
  const activeAgeZone = data.profile?.profile.ageZone ?? "ADULT";
  const zoneHref =
    activeAgeZone === "SENIOR"
      ? "/senior"
      : activeAgeZone === "KIDS"
        ? "/kids"
        : "/adult";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[#0D9488]">
            {d.greeting}, {data.profile?.profile.displayName || actorName}
          </p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
            {d.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--ms-muted)]">{d.subtitle}</p>
        </div>
        {data.profile && (
          <Link
            href={zoneHref}
            className="inline-flex items-center gap-2 self-start rounded-xl bg-[#0D9488] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F766E] sm:self-auto"
          >
            <span>{messages.ageZones[activeAgeZone]}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load()}
          retryLabel={messages.common.retry}
        />
      )}

      {!data.profile ? (
        <EmptyStateCard
          title={messages.common.noProfileTitle}
          body={messages.common.noProfileBody}
          action={
            <Link
              href="/patient/profile"
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D9488] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E]"
            >
              <User className="h-4 w-4" aria-hidden="true" />
              <span>{messages.common.createProfileCta}</span>
            </Link>
          }
        />
      ) : (
        <>
          {/* Identity & Profile Completion Row */}
          <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5 lg:col-span-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--ms-muted)]">
                    {d.identityTitle}
                  </h2>
                  <p className="mt-1 text-lg font-bold text-[var(--ms-ink)]">
                    {data.profile.profile.fullName}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--ms-muted)]">
                    {d.ageZoneLabel}:{" "}
                    <span className="font-semibold text-[#0D9488]">
                      {messages.ageZones[activeAgeZone]}
                    </span>{" "}
                    · {data.profile.timezone}
                  </p>
                </div>
                <Link
                  href="/patient/profile"
                  className="rounded-lg border border-[var(--ms-border)] px-3 py-1.5 text-xs font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                >
                  {messages.common.viewAll}
                </Link>
              </div>

              <div className="mt-4 grid gap-3 border-t border-[var(--ms-border)] pt-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-[var(--ms-muted)]">
                    {messages.profile.bloodGroup}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--ms-ink)]">
                    {data.profile.profile.bloodGroup.replace("_", " ")}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--ms-muted)]">
                    {messages.profile.phone}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--ms-ink)]">
                    {data.profile.profile.phone || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[var(--ms-muted)]">
                    {messages.profile.district}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[var(--ms-ink)]">
                    {data.profile.profile.district || "—"}
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--ms-muted)]">
                  {d.completionTitle}
                </h2>
                <span className="text-lg font-bold text-[#0D9488]">
                  {data.profile.completion.percent}%
                </span>
              </div>
              <div
                className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--ms-surface-subtle)]"
                role="progressbar"
                aria-valuenow={data.profile.completion.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-[#0D9488] transition-all"
                  style={{ width: `${data.profile.completion.percent}%` }}
                />
              </div>
              {data.profile.completion.missingFields.length > 0 ? (
                <p className="mt-3 text-xs text-[var(--ms-muted)]">
                  {d.completionMissing}:{" "}
                  {data.profile.completion.missingFields.join(", ")}
                </p>
              ) : (
                <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>100%</span>
                </p>
              )}
            </section>
          </div>

          {/* Health Summary & Emergency Contacts Row */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HeartPulse
                    className="h-4.5 w-4.5 text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                    {d.allergiesMedicationsTitle}
                  </h2>
                </div>
                <Link
                  href="/patient/health-summary"
                  className="text-xs font-semibold text-[#0D9488] hover:underline"
                >
                  {messages.common.viewAll}
                </Link>
              </div>
              <p className="mt-1 text-[11px] font-medium text-[var(--ms-muted)]">
                {messages.healthSummary.provenanceBadge}
              </p>

              {!data.baseline ? (
                <p className="mt-3 text-sm text-[var(--ms-muted)]">
                  {d.noBaselineYet}
                </p>
              ) : (
                <dl className="mt-4 space-y-3 text-sm">
                  <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                    <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                      {messages.healthSummary.allergiesLabel}
                    </dt>
                    <dd className="mt-0.5 text-[var(--ms-ink)]">
                      {data.baseline.allergies.redactedByConsent
                        ? messages.healthSummary.redactedLabel
                        : data.baseline.allergies.summary ||
                          messages.healthSummary.reportingStatus[
                            data.baseline.allergies.status
                          ]}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                    <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                      {messages.healthSummary.medicationsLabel}
                    </dt>
                    <dd className="mt-0.5 text-[var(--ms-ink)]">
                      {data.baseline.medications.redactedByConsent
                        ? messages.healthSummary.redactedLabel
                        : data.baseline.medications.summary ||
                          messages.healthSummary.reportingStatus[
                            data.baseline.medications.status
                          ]}
                    </dd>
                  </div>
                </dl>
              )}
            </section>

            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PhoneCall
                    className="h-4.5 w-4.5 text-[#2563EB]"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                    {d.emergencyOverviewTitle}
                  </h2>
                </div>
                <Link
                  href="/patient/emergency-contacts"
                  className="text-xs font-semibold text-[#0D9488] hover:underline"
                >
                  {messages.common.viewAll}
                </Link>
              </div>

              {data.contacts.length === 0 ? (
                <p className="mt-3 text-sm text-[var(--ms-muted)]">
                  {d.noEmergencyContactsYet}
                </p>
              ) : (
                <ul className="mt-4 space-y-2.5">
                  {data.contacts.slice(0, 3).map((contact) => (
                    <li
                      key={contact.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--ms-surface-subtle)] px-3.5 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--ms-ink)]">
                          {contact.contactName}
                          {contact.isPrimary && (
                            <span className="ml-2 rounded-full bg-teal-600/15 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                              {messages.emergencyContacts.primaryBadge}
                            </span>
                          )}
                        </p>
                        <p className="truncate text-xs text-[var(--ms-muted)]">
                          {contact.relationship} · {contact.phone}
                        </p>
                      </div>
                      <a
                        href={`tel:${contact.phone}`}
                        className="shrink-0 rounded-lg border border-[var(--ms-border)] bg-[var(--ms-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                      >
                        {messages.emergencyContacts.callNow}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Dependents, Privacy & Subscription Row */}
          <div className="grid gap-4 md:grid-cols-3">
            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Baby
                    className="h-4.5 w-4.5 text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <h2 className="text-sm font-semibold text-[var(--ms-ink)]">
                    {d.dependentsOverviewTitle}
                  </h2>
                </div>
                <Link
                  href="/kids"
                  className="text-xs font-semibold text-[#0D9488] hover:underline"
                >
                  {messages.nav.kidsZone}
                </Link>
              </div>
              {data.dependents.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--ms-muted)]">
                  {d.noDependentsYet}
                </p>
              ) : (
                <ul className="mt-3 space-y-2 text-xs">
                  {data.dependents.slice(0, 3).map((dep) => (
                    <li
                      key={dep.guardianRelationshipId}
                      className="flex items-center justify-between rounded-lg bg-[var(--ms-surface-subtle)] px-3 py-2"
                    >
                      <span className="truncate font-medium text-[var(--ms-ink)]">
                        {dep.minorSummary.displayName ||
                          dep.minorSummary.fullName ||
                          messages.ageZones.KIDS}
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--ms-muted)]">
                        {dep.verificationStatus}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className="h-4.5 w-4.5 text-[#10B981]"
                    aria-hidden="true"
                  />
                  <h2 className="text-sm font-semibold text-[var(--ms-ink)]">
                    {d.privacyOverviewTitle}
                  </h2>
                </div>
                <Link
                  href="/account/security"
                  className="text-xs font-semibold text-[#0D9488] hover:underline"
                >
                  {messages.common.viewAll}
                </Link>
              </div>
              <p className="mt-3 text-2xl font-bold text-[var(--ms-ink)]">
                {data.consents.length}
              </p>
              <p className="mt-1 text-xs text-[var(--ms-muted)]">
                {data.consents.length === 0
                  ? d.noConsentsYet
                  : d.activeConsentsLabel}
              </p>
            </section>

            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard
                    className="h-4.5 w-4.5 text-[#2563EB]"
                    aria-hidden="true"
                  />
                  <h2 className="text-sm font-semibold text-[var(--ms-ink)]">
                    {d.subscriptionOverviewTitle}
                  </h2>
                </div>
                <Link
                  href="/account/subscriptions"
                  className="text-xs font-semibold text-[#0D9488] hover:underline"
                >
                  {messages.common.viewAll}
                </Link>
              </div>
              <p className="mt-3 text-base font-bold text-[var(--ms-ink)]">
                {data.subscription?.planName ?? "Patient Free"}
              </p>
              <p className="mt-1 text-xs text-[var(--ms-muted)]">
                {d.statusLabel}: {data.subscription?.status ?? "ACTIVE"}
              </p>
            </section>
          </div>
        </>
      )}

      {/* Privacy & Disabled Clinical Services Notice */}
      <footer className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)] space-y-1">
        <p>{messages.common.privacyBanner}</p>
        <p>{messages.common.disabledServicesNotice}</p>
      </footer>
    </div>
  );
}

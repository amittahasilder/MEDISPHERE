"use client";

import Link from "next/link";
import {
  Activity,
  CreditCard,
  HeartPulse,
  PhoneCall,
  Shield,
  User,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  fetchBaselineHealth,
  fetchEmergencyContacts,
  fetchMyPatientProfile,
  fetchPatientSubscriptionSummary,
  isAbortError,
  type BaselineHealthSummaryDto,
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

export function AdultZonePanel() {
  const { messages, formatApiError } = usePatientShell();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<MyPatientProfilePayload | null>(null);
  const [baseline, setBaseline] = useState<BaselineHealthSummaryDto | null>(
    null,
  );
  const [contacts, setContacts] = useState<readonly EmergencyContactDto[]>([]);
  const [subscription, setSubscription] =
    useState<SubscriptionOverviewDto | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const [me, sub] = await Promise.all([
          fetchMyPatientProfile(signal),
          fetchPatientSubscriptionSummary(signal),
        ]);
        setProfile(me);
        setSubscription(sub);
        if (!me) {
          setError(null);
          return;
        }
        const [b, c] = await Promise.all([
          fetchBaselineHealth(me.profile.id, signal).catch(() => null),
          fetchEmergencyContacts(me.profile.id, signal).catch(() => ({
            contacts: [],
            maxContacts: 5,
          })),
        ]);
        setBaseline(b);
        setContacts(c.contacts);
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

  if (loading) return <PageSkeleton />;

  const m = messages.adultZone;

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB] text-white">
          <Activity className="h-6 w-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
            {m.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
        </div>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load()}
          retryLabel={messages.common.retry}
        />
      )}

      {!profile ? (
        <EmptyStateCard
          title={messages.common.noProfileTitle}
          body={messages.common.noProfileBody}
          action={
            <Link
              href="/patient/profile"
              className="rounded-xl bg-[#0D9488] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E]"
            >
              {messages.common.createProfileCta}
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <User className="h-4.5 w-4.5 text-[#0D9488]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {m.profileCard}
                </h2>
              </div>
              <Link
                href="/patient/profile"
                className="text-xs font-semibold text-[#0D9488] hover:underline"
              >
                {m.openProfile}
              </Link>
            </div>
            <p className="mt-3 text-base font-bold text-[var(--ms-ink)]">
              {profile.profile.fullName}
            </p>
            <p className="mt-1 text-xs text-[var(--ms-muted)]">
              {messages.profile.bloodGroup}:{" "}
              {profile.profile.bloodGroup.replace("_", " ")} ·{" "}
              {messages.dashboard.completionTitle}:{" "}
              {profile.completion.percent}%
            </p>
          </section>

          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HeartPulse
                  className="h-4.5 w-4.5 text-[#0D9488]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {m.healthCard}
                </h2>
              </div>
              <Link
                href="/patient/health-summary"
                className="text-xs font-semibold text-[#0D9488] hover:underline"
              >
                {m.openHealthSummary}
              </Link>
            </div>
            <p className="mt-1 text-[11px] text-[var(--ms-muted)]">
              {messages.healthSummary.provenanceBadge}
            </p>
            <p className="mt-2.5 text-sm text-[var(--ms-ink)]">
              {baseline && !baseline.allergies.redactedByConsent
                ? `${messages.healthSummary.allergiesLabel}: ${
                    baseline.allergies.summary ||
                    messages.healthSummary.reportingStatus[
                      baseline.allergies.status
                    ]
                  }`
                : messages.dashboard.noBaselineYet}
            </p>
          </section>

          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PhoneCall
                  className="h-4.5 w-4.5 text-[#2563EB]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {m.emergencyCard}
                </h2>
              </div>
              <Link
                href="/patient/emergency-contacts"
                className="text-xs font-semibold text-[#0D9488] hover:underline"
              >
                {m.openEmergency}
              </Link>
            </div>
            <p className="mt-3 text-sm text-[var(--ms-muted)]">
              {contacts.length > 0
                ? `${contacts[0]!.contactName} (${contacts[0]!.phone})`
                : messages.dashboard.noEmergencyContactsYet}
            </p>
          </section>

          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard
                  className="h-4.5 w-4.5 text-[#10B981]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {m.subscriptionCard}
                </h2>
              </div>
              <Link
                href="/account/subscriptions"
                className="text-xs font-semibold text-[#0D9488] hover:underline"
              >
                {m.openSubscriptions}
              </Link>
            </div>
            <p className="mt-3 text-base font-bold text-[var(--ms-ink)]">
              {subscription?.planName ?? "Patient Free"}
            </p>
            <p className="mt-0.5 text-xs text-[var(--ms-muted)]">
              {messages.dashboard.statusLabel}: {subscription?.status ?? "ACTIVE"}
            </p>
          </section>

          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5 md:col-span-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Shield
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#0D9488]"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                    {m.privacyCard}
                  </h2>
                  <p className="mt-1 text-sm text-[var(--ms-muted)]">
                    {m.privacyBody}
                  </p>
                </div>
              </div>
              <Link
                href="/account/security"
                className="shrink-0 rounded-xl border border-[var(--ms-border)] px-4 py-2 text-sm font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
              >
                {m.openSecurity}
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

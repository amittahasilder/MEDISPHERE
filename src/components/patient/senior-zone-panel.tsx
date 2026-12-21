"use client";

import Link from "next/link";
import {
  HeartPulse,
  PhoneCall,
  ShieldCheck,
  User,
  UserCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  fetchBaselineHealth,
  fetchCaregivers,
  fetchEmergencyContacts,
  fetchMyPatientProfile,
  isAbortError,
  type BaselineHealthSummaryDto,
  type CaregiverRelationshipDto,
  type EmergencyContactDto,
  type MyPatientProfilePayload,
} from "@/lib/api/patient-client";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

export function SeniorZonePanel() {
  const { messages, formatApiError } = usePatientShell();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<MyPatientProfilePayload | null>(null);
  const [baseline, setBaseline] = useState<BaselineHealthSummaryDto | null>(
    null,
  );
  const [contacts, setContacts] = useState<readonly EmergencyContactDto[]>([]);
  const [caregivers, setCaregivers] = useState<
    readonly CaregiverRelationshipDto[]
  >([]);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const me = await fetchMyPatientProfile(signal);
        setProfile(me);
        if (!me) {
          setError(null);
          return;
        }
        const id = me.profile.id;
        const [b, c, cg] = await Promise.all([
          fetchBaselineHealth(id, signal).catch(() => null),
          fetchEmergencyContacts(id, signal).catch(() => ({
            contacts: [],
            maxContacts: 5,
          })),
          fetchCaregivers(id, signal).catch(() => []),
        ]);
        setBaseline(b);
        setContacts(c.contacts);
        setCaregivers(cg);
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

  const m = messages.seniorZone;

  return (
    <div className="space-y-6 text-base leading-relaxed">
      <div className="rounded-2xl border-2 border-[#0D9488] bg-[var(--ms-surface)] p-6">
        <div className="flex items-start gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0D9488] text-white">
            <UserCheck className="h-7 w-7" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-[var(--ms-ink)]">
              {m.title}
            </h1>
            <p className="mt-1.5 text-base text-[var(--ms-muted)]">
              {m.subtitle}
            </p>
            <p className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--ms-surface-subtle)] p-3 text-sm font-medium text-[var(--ms-ink)]">
              <ShieldCheck
                className="mt-0.5 h-5 w-5 shrink-0 text-[#0D9488]"
                aria-hidden="true"
              />
              <span>{m.autonomyNotice}</span>
            </p>
          </div>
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
              className="inline-flex min-h-[48px] items-center rounded-xl bg-[#0D9488] px-6 py-3 text-base font-semibold text-white hover:bg-[#0F766E]"
            >
              {messages.common.createProfileCta}
            </Link>
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Emergency Call Shortcuts — generous touch targets */}
          <section className="rounded-2xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface)] p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <PhoneCall
                  className="h-6 w-6 text-[#2563EB]"
                  aria-hidden="true"
                />
                <h2 className="text-xl font-bold text-[var(--ms-ink)]">
                  {m.emergencyShortcutTitle}
                </h2>
              </div>
              <Link
                href="/patient/emergency-contacts"
                className="inline-flex min-h-[44px] items-center rounded-xl border-2 border-[var(--ms-border)] px-4 text-sm font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
              >
                {messages.common.viewAll}
              </Link>
            </div>

            {contacts.length === 0 ? (
              <p className="mt-4 text-base text-[var(--ms-muted)]">
                {messages.dashboard.noEmergencyContactsYet}
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {contacts.slice(0, 3).map((contact) => (
                  <li
                    key={contact.id}
                    className="flex flex-col gap-3 rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-lg font-bold text-[var(--ms-ink)]">
                        {contact.contactName}
                      </p>
                      <p className="text-sm text-[var(--ms-muted)]">
                        {contact.relationship} · {contact.phone}
                      </p>
                    </div>
                    <a
                      href={`tel:${contact.phone}`}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-5 py-2.5 text-base font-bold text-white hover:bg-[#0F766E]"
                    >
                      <PhoneCall className="h-5 w-5" aria-hidden="true" />
                      <span>{messages.emergencyContacts.callNow}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Reported Medications & Allergies */}
          <section className="rounded-2xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface)] p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <HeartPulse
                  className="h-6 w-6 text-[#0D9488]"
                  aria-hidden="true"
                />
                <h2 className="text-xl font-bold text-[var(--ms-ink)]">
                  {m.medicationsTitle}
                </h2>
              </div>
              <Link
                href="/patient/health-summary"
                className="inline-flex min-h-[44px] items-center rounded-xl border-2 border-[var(--ms-border)] px-4 text-sm font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
              >
                {messages.common.edit}
              </Link>
            </div>
            <p className="mt-2 text-sm text-[var(--ms-muted)]">
              {m.medicationsDisclaimer}
            </p>
            <dl className="mt-4 space-y-3">
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-4">
                <dt className="text-sm font-semibold text-[var(--ms-muted)]">
                  {messages.healthSummary.medicationsLabel}
                </dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--ms-ink)]">
                  {baseline && !baseline.medications.redactedByConsent
                    ? baseline.medications.summary ||
                      messages.healthSummary.reportingStatus[
                        baseline.medications.status
                      ]
                    : messages.healthSummary.reportingStatus.UNKNOWN}
                </dd>
              </div>
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-4">
                <dt className="text-sm font-semibold text-[var(--ms-muted)]">
                  {messages.healthSummary.allergiesLabel}
                </dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--ms-ink)]">
                  {baseline && !baseline.allergies.redactedByConsent
                    ? baseline.allergies.summary ||
                      messages.healthSummary.reportingStatus[
                        baseline.allergies.status
                      ]
                    : messages.healthSummary.reportingStatus.UNKNOWN}
                </dd>
              </div>
            </dl>
          </section>

          {/* Authorized Caregivers Overview */}
          <section className="rounded-2xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface)] p-6">
            <div className="flex items-center gap-2.5">
              <Users className="h-6 w-6 text-[#0D9488]" aria-hidden="true" />
              <h2 className="text-xl font-bold text-[var(--ms-ink)]">
                {m.caregiversTitle}
              </h2>
            </div>
            {caregivers.length === 0 ? (
              <p className="mt-4 text-base text-[var(--ms-muted)]">
                {m.caregiversEmpty}
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {caregivers.map((cg) => (
                  <li
                    key={cg.id}
                    className="rounded-xl bg-[var(--ms-surface-subtle)] p-4"
                  >
                    <p className="text-base font-bold text-[var(--ms-ink)]">
                      {cg.relationshipLabel} ({cg.status})
                    </p>
                    <p className="mt-1 text-sm text-[var(--ms-muted)]">
                      {m.caregiversNoAutoAccess}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Easy Account & Profile Controls */}
          <section className="rounded-2xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface)] p-6">
            <div className="flex items-center gap-2.5">
              <User className="h-6 w-6 text-[#2563EB]" aria-hidden="true" />
              <h2 className="text-xl font-bold text-[var(--ms-ink)]">
                {m.profileControlsTitle}
              </h2>
            </div>
            <p className="mt-2 text-sm text-[var(--ms-muted)]">
              {m.textSizeHint}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Link
                href="/patient/profile"
                className="inline-flex min-h-[52px] items-center justify-center rounded-xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] px-4 text-base font-semibold text-[var(--ms-ink)] hover:border-[#0D9488]"
              >
                {messages.nav.profile}
              </Link>
              <Link
                href="/patient/health-summary"
                className="inline-flex min-h-[52px] items-center justify-center rounded-xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] px-4 text-base font-semibold text-[var(--ms-ink)] hover:border-[#0D9488]"
              >
                {messages.nav.healthSummary}
              </Link>
              <Link
                href="/patient/emergency-contacts"
                className="inline-flex min-h-[52px] items-center justify-center rounded-xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] px-4 text-base font-semibold text-[var(--ms-ink)] hover:border-[#0D9488]"
              >
                {messages.nav.emergencyContacts}
              </Link>
              <Link
                href="/account/security"
                className="inline-flex min-h-[52px] items-center justify-center rounded-xl border-2 border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] px-4 text-base font-semibold text-[var(--ms-ink)] hover:border-[#0D9488]"
              >
                {messages.nav.accountSettings}
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

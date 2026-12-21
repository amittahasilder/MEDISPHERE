"use client";

import {
  Baby,
  HeartPulse,
  Info,
  Lock,
  PhoneCall,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchBaselineHealth,
  fetchEmergencyContacts,
  fetchMinorDetail,
  fetchMyDependents,
  isAbortError,
  type BaselineHealthSummaryDto,
  type DependentSummaryDto,
  type EmergencyContactDto,
  type MinorDetailPayload,
} from "@/lib/api/patient-client";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

interface ActiveMinorData {
  readonly detail: MinorDetailPayload | null;
  readonly contacts: readonly EmergencyContactDto[];
  readonly baseline: BaselineHealthSummaryDto | null;
  readonly restrictedMessage: string | null;
}

export function KidsZonePanel() {
  const { messages, formatApiError } = usePatientShell();
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [dependents, setDependents] = useState<readonly DependentSummaryDto[]>(
    [],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeData, setActiveData] = useState<ActiveMinorData>({
    detail: null,
    contacts: [],
    baseline: null,
    restrictedMessage: null,
  });

  // Track active subject request token so stale responses never overwrite state
  const activeAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const loadDependents = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoadingList(true);
        setListError(null);
      }
      try {
        const list = await fetchMyDependents(signal);
        setDependents(list);
        setSelectedId((prev) =>
          prev && list.some((d) => d.minorPatientId === prev)
            ? prev
            : (list[0]?.minorPatientId ?? null),
        );
        setListError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setListError(formatApiError(err));
      } finally {
        setLoadingList(false);
      }
    },
    [formatApiError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        void loadDependents(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [loadDependents]);

  const selectedDep =
    dependents.find((d) => d.minorPatientId === selectedId) ?? null;

  const handleSelectDependent = useCallback((minorPatientId: string) => {
    // Immediately clear previous subject information and abort any in-flight fetch
    activeAbortRef.current?.abort();
    requestSeqRef.current += 1;
    setActiveData({
      detail: null,
      contacts: [],
      baseline: null,
      restrictedMessage: null,
    });
    setSelectedId(minorPatientId);
  }, []);

  useEffect(() => {
    activeAbortRef.current?.abort();
    const seq = ++requestSeqRef.current;

    if (!selectedDep) {
      return;
    }

    if (
      !selectedDep.canViewPrivateProfile ||
      selectedDep.verificationStatus !== "VERIFIED" ||
      selectedDep.isDisputed
    ) {
      void Promise.resolve().then(() => {
        if (requestSeqRef.current !== seq) return;
        setLoadingDetail(false);
        setActiveData({
          detail: null,
          contacts: [],
          baseline: null,
          restrictedMessage:
            selectedDep.isDisputed ||
            selectedDep.verificationStatus === "SUSPENDED" ||
            selectedDep.verificationStatus === "REVOKED"
              ? messages.kidsZone.disputedGuidance
              : messages.kidsZone.pendingGuidance,
        });
      });
      return;
    }

    const controller = new AbortController();
    activeAbortRef.current = controller;

    void (async () => {
      setLoadingDetail(true);
      try {
        const [detail, contactsRes, baseline] = await Promise.all([
          fetchMinorDetail(selectedDep.minorPatientId, controller.signal),
          fetchEmergencyContacts(
            selectedDep.minorPatientId,
            controller.signal,
          ).catch(() => ({ contacts: [], maxContacts: 5 })),
          fetchBaselineHealth(
            selectedDep.minorPatientId,
            controller.signal,
          ).catch(() => null),
        ]);
        if (requestSeqRef.current !== seq) return;
        setActiveData({
          detail,
          contacts: contactsRes.contacts,
          baseline,
          restrictedMessage: null,
        });
      } catch (err) {
        if (isAbortError(err) || requestSeqRef.current !== seq) return;
        setActiveData({
          detail: null,
          contacts: [],
          baseline: null,
          restrictedMessage: formatApiError(err),
        });
      } finally {
        if (requestSeqRef.current === seq) {
          setLoadingDetail(false);
        }
      }
    })();

    return () => controller.abort();
  }, [selectedDep, formatApiError, messages.kidsZone]);

  if (loadingList) return <PageSkeleton />;

  const m = messages.kidsZone;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-teal-200/80 bg-teal-50/70 p-6 dark:border-teal-900/60 dark:bg-teal-950/30">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0D9488] text-white">
            <Baby className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
              {m.title}
            </h1>
            <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
            <p className="mt-2 text-xs font-medium text-teal-800 dark:text-teal-300">
              {m.guardianNotice}
            </p>
          </div>
        </div>
      </div>

      {listError && (
        <ErrorBanner
          message={listError}
          onRetry={() => void loadDependents()}
          retryLabel={messages.common.retry}
        />
      )}

      {dependents.length === 0 ? (
        <EmptyStateCard
          title={m.noDependentsTitle}
          body={m.noDependentsBody}
        />
      ) : (
        <>
          <div className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <label
              htmlFor="kids-dependent-select"
              className="block text-sm font-semibold text-[var(--ms-ink)]"
            >
              {m.selectDependent}
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {dependents.map((dep) => {
                const selected = dep.minorPatientId === selectedId;
                const verified =
                  dep.verificationStatus === "VERIFIED" && !dep.isDisputed;
                return (
                  <button
                    key={dep.guardianRelationshipId}
                    type="button"
                    onClick={() => handleSelectDependent(dep.minorPatientId)}
                    aria-pressed={selected}
                    className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors ${
                      selected
                        ? "border-[#0D9488] bg-teal-600/10 text-teal-800 dark:text-teal-200"
                        : "border-[var(--ms-border)] bg-[var(--ms-bg)] text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                    }`}
                  >
                    {verified ? (
                      <ShieldCheck
                        className="h-4 w-4 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <Lock
                        className="h-4 w-4 text-amber-600"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {dep.minorSummary.displayName ||
                        dep.minorSummary.fullName ||
                        messages.ageZones.KIDS}
                    </span>
                    <span className="rounded-full bg-[var(--ms-surface-subtle)] px-2 py-0.5 text-[11px]">
                      {verified ? m.statusVerified : dep.verificationStatus}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {loadingDetail ? (
            <PageSkeleton />
          ) : activeData.restrictedMessage ? (
            <div
              role="status"
              className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <Lock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">{m.statusRestricted}</p>
                <p>{activeData.restrictedMessage}</p>
              </div>
            </div>
          ) : activeData.detail ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
                <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                  {m.profileCardTitle}
                </h2>
                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-[var(--ms-muted)]">
                      {messages.profile.fullName}
                    </dt>
                    <dd className="mt-0.5 font-semibold text-[var(--ms-ink)]">
                      {activeData.detail.fullName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--ms-muted)]">
                      {messages.profile.bloodGroup}
                    </dt>
                    <dd className="mt-0.5 font-semibold text-[var(--ms-ink)]">
                      {activeData.detail.bloodGroup.replace("_", " ")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--ms-muted)]">
                      {messages.profile.dateOfBirth}
                    </dt>
                    <dd className="mt-0.5 font-semibold text-[var(--ms-ink)]">
                      {activeData.detail.dateOfBirth.slice(0, 10)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--ms-muted)]">
                      {m.statusVerified}
                    </dt>
                    <dd className="mt-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      {selectedDep?.relationshipType ?? m.statusVerified}
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-xs text-[var(--ms-muted)]">
                  {m.adulthoodNotice}
                </p>
              </section>

              <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
                <div className="flex items-center gap-2">
                  <HeartPulse
                    className="h-4.5 w-4.5 text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                    {m.baselineCardTitle}
                  </h2>
                </div>
                <p className="mt-1 text-[11px] text-[var(--ms-muted)]">
                  {messages.healthSummary.provenanceBadge}
                </p>
                {!activeData.baseline ? (
                  <p className="mt-3 text-sm text-[var(--ms-muted)]">
                    {messages.dashboard.noBaselineYet}
                  </p>
                ) : (
                  <dl className="mt-4 space-y-2.5 text-sm">
                    <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                      <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                        {messages.healthSummary.allergiesLabel}
                      </dt>
                      <dd className="mt-0.5 text-[var(--ms-ink)]">
                        {activeData.baseline.allergies.redactedByConsent
                          ? messages.healthSummary.redactedLabel
                          : activeData.baseline.allergies.summary ||
                            messages.healthSummary.reportingStatus[
                              activeData.baseline.allergies.status
                            ]}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                      <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                        {messages.healthSummary.medicationsLabel}
                      </dt>
                      <dd className="mt-0.5 text-[var(--ms-ink)]">
                        {activeData.baseline.medications.redactedByConsent
                          ? messages.healthSummary.redactedLabel
                          : activeData.baseline.medications.summary ||
                            messages.healthSummary.reportingStatus[
                              activeData.baseline.medications.status
                            ]}
                      </dd>
                    </div>
                  </dl>
                )}
              </section>

              <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5 lg:col-span-2">
                <div className="flex items-center gap-2">
                  <PhoneCall
                    className="h-4.5 w-4.5 text-[#2563EB]"
                    aria-hidden="true"
                  />
                  <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                    {m.emergencyCardTitle}
                  </h2>
                </div>
                {activeData.contacts.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--ms-muted)]">
                    {messages.dashboard.noEmergencyContactsYet}
                  </p>
                ) : (
                  <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                    {activeData.contacts.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--ms-surface-subtle)] px-4 py-3 text-sm"
                      >
                        <div>
                          <p className="font-semibold text-[var(--ms-ink)]">
                            {c.contactName}
                          </p>
                          <p className="text-xs text-[var(--ms-muted)]">
                            {c.relationship} · {c.phone}
                          </p>
                        </div>
                        <a
                          href={`tel:${c.phone}`}
                          className="rounded-lg bg-[#0D9488] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {messages.emergencyContacts.callNow}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </>
      )}

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>{m.futureModuleNotice}</p>
      </div>
    </div>
  );
}

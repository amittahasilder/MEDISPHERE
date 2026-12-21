"use client";

import Link from "next/link";
import { Clock, Info, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  fetchBaselineHealth,
  fetchBaselineHealthHistory,
  fetchMyPatientProfile,
  isAbortError,
  saveBaselineHealth,
  type BaselineHealthSummaryDto,
  type BaselineHistoryEventDto,
  type BaselineReportingStatusCode,
} from "@/lib/api/patient-client";
import {
  ConfirmDialog,
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

const BLOOD_GROUPS = [
  "UNKNOWN",
  "A_POS",
  "A_NEG",
  "B_POS",
  "B_NEG",
  "AB_POS",
  "AB_NEG",
  "O_POS",
  "O_NEG",
] as const;

export function HealthSummaryPanel() {
  const { messages, pushToast, formatApiError } = usePatientShell();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<BaselineHealthSummaryDto | null>(
    null,
  );
  const [history, setHistory] = useState<readonly BaselineHistoryEventDto[]>(
    [],
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form state
  const [bloodGroup, setBloodGroup] = useState("UNKNOWN");
  const [bloodGroupStatus, setBloodGroupStatus] =
    useState<BaselineReportingStatusCode>("UNKNOWN");
  const [allergiesStatus, setAllergiesStatus] =
    useState<BaselineReportingStatusCode>("UNKNOWN");
  const [allergiesSummary, setAllergiesSummary] = useState("");
  const [medicationsStatus, setMedicationsStatus] =
    useState<BaselineReportingStatusCode>("UNKNOWN");
  const [medicationsSummary, setMedicationsSummary] = useState("");
  const [conditionsStatus, setConditionsStatus] =
    useState<BaselineReportingStatusCode>("UNKNOWN");
  const [conditionsSummary, setConditionsSummary] = useState("");
  const [notesStatus, setNotesStatus] =
    useState<BaselineReportingStatusCode>("UNKNOWN");
  const [emergencyNotes, setEmergencyNotes] = useState("");

  const hydrateBaseline = useCallback((b: BaselineHealthSummaryDto) => {
    setBaseline(b);
    if (!b.bloodGroup.redactedByConsent) {
      setBloodGroup(b.bloodGroup.value);
      setBloodGroupStatus(b.bloodGroup.status);
    }
    if (!b.allergies.redactedByConsent) {
      setAllergiesStatus(b.allergies.status);
      setAllergiesSummary(b.allergies.summary ?? "");
    }
    if (!b.medications.redactedByConsent) {
      setMedicationsStatus(b.medications.status);
      setMedicationsSummary(b.medications.summary ?? "");
    }
    if (!b.conditions.redactedByConsent) {
      setConditionsStatus(b.conditions.status);
      setConditionsSummary(b.conditions.summary ?? "");
    }
    if (!b.emergencyNotes.redactedByConsent) {
      setNotesStatus(b.emergencyNotes.status);
      setEmergencyNotes(b.emergencyNotes.summary ?? "");
    }
  }, []);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const me = await fetchMyPatientProfile(signal);
        if (!me) {
          setPatientId(null);
          setError(null);
          return;
        }
        const id = me.profile.id;
        setPatientId(id);
        const [summary, events] = await Promise.all([
          fetchBaselineHealth(id, signal),
          fetchBaselineHealthHistory(id, signal).catch(() => []),
        ]);
        hydrateBaseline(summary);
        setHistory(events);
        setError(null);
      } catch (err) {
        if (isAbortError(err)) return;
        setError(formatApiError(err));
      } finally {
        setLoading(false);
      }
    },
    [formatApiError, hydrateBaseline],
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

  const handleRequestSave = (e: FormEvent) => {
    e.preventDefault();
    setConfirmOpen(true);
  };

  const handleConfirmedSave = async () => {
    if (!patientId || saving) return;
    setSaving(true);
    setError(null);
    try {
      await saveBaselineHealth(patientId, {
        bloodGroup,
        bloodGroupStatus,
        allergiesStatus,
        allergiesSummary:
          allergiesStatus === "PATIENT_REPORTED"
            ? allergiesSummary.trim() || null
            : null,
        medicationsStatus,
        currentMedicationsSummary:
          medicationsStatus === "PATIENT_REPORTED"
            ? medicationsSummary.trim() || null
            : null,
        conditionsStatus,
        chronicConditionsSummary:
          conditionsStatus === "PATIENT_REPORTED"
            ? conditionsSummary.trim() || null
            : null,
        notesStatus,
        emergencyNotes:
          notesStatus === "PATIENT_REPORTED"
            ? emergencyNotes.trim() || null
            : null,
      });
      const [refreshed, events] = await Promise.all([
        fetchBaselineHealth(patientId),
        fetchBaselineHealthHistory(patientId).catch(() => []),
      ]);
      hydrateBaseline(refreshed);
      setHistory(events);
      setConfirmOpen(false);
      pushToast("success", messages.healthSummary.savedToast);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      setConfirmOpen(false);
      pushToast("error", msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <PageSkeleton />;

  const m = messages.healthSummary;

  if (!patientId) {
    return (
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
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{m.provenanceBadge}</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
          {m.title}
        </h1>
        <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]" aria-hidden="true" />
        <p>{m.nonDiagnosticNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load()}
          retryLabel={messages.common.retry}
        />
      )}

      <form
        onSubmit={handleRequestSave}
        className="space-y-5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
      >
        {/* Blood Group */}
        <div className="grid gap-4 border-b border-[var(--ms-border)] pb-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="hs-blood-status"
              className="block text-sm font-semibold text-[var(--ms-ink)]"
            >
              {m.bloodGroupLabel} — {m.statusFieldLabel}
            </label>
            <select
              id="hs-blood-status"
              value={bloodGroupStatus}
              onChange={(e) =>
                setBloodGroupStatus(
                  e.target.value as BaselineReportingStatusCode,
                )
              }
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              <option value="UNKNOWN">{m.reportingStatus.UNKNOWN}</option>
              <option value="NONE_REPORTED">
                {m.reportingStatus.NONE_REPORTED}
              </option>
              <option value="PATIENT_REPORTED">
                {m.reportingStatus.PATIENT_REPORTED}
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="hs-blood-value"
              className="block text-sm font-semibold text-[var(--ms-ink)]"
            >
              {m.bloodGroupLabel}
            </label>
            <select
              id="hs-blood-value"
              value={bloodGroup}
              onChange={(e) => setBloodGroup(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              {BLOOD_GROUPS.map((bg) => (
                <option key={bg} value={bg}>
                  {bg.replace("_", " ")}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category text blocks */}
        {[
          {
            id: "allergies",
            label: m.allergiesLabel,
            status: allergiesStatus,
            setStatus: setAllergiesStatus,
            value: allergiesSummary,
            setValue: setAllergiesSummary,
          },
          {
            id: "medications",
            label: m.medicationsLabel,
            status: medicationsStatus,
            setStatus: setMedicationsStatus,
            value: medicationsSummary,
            setValue: setMedicationsSummary,
          },
          {
            id: "conditions",
            label: m.conditionsLabel,
            status: conditionsStatus,
            setStatus: setConditionsStatus,
            value: conditionsSummary,
            setValue: setConditionsSummary,
          },
          {
            id: "notes",
            label: m.notesLabel,
            status: notesStatus,
            setStatus: setNotesStatus,
            value: emergencyNotes,
            setValue: setEmergencyNotes,
          },
        ].map((cat) => (
          <div
            key={cat.id}
            className="space-y-2.5 border-b border-[var(--ms-border)] pb-5 last:border-b-0 last:pb-0"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label
                htmlFor={`hs-${cat.id}-status`}
                className="text-sm font-semibold text-[var(--ms-ink)]"
              >
                {cat.label}
              </label>
              <select
                id={`hs-${cat.id}-status`}
                value={cat.status}
                onChange={(e) =>
                  cat.setStatus(e.target.value as BaselineReportingStatusCode)
                }
                className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-1.5 text-xs font-medium sm:w-60"
              >
                <option value="UNKNOWN">{m.reportingStatus.UNKNOWN}</option>
                <option value="NONE_REPORTED">
                  {m.reportingStatus.NONE_REPORTED}
                </option>
                <option value="PATIENT_REPORTED">
                  {m.reportingStatus.PATIENT_REPORTED}
                </option>
              </select>
            </div>
            {cat.status === "PATIENT_REPORTED" && (
              <textarea
                id={`hs-${cat.id}-text`}
                rows={2}
                maxLength={1000}
                value={cat.value}
                onChange={(e) => cat.setValue(e.target.value)}
                placeholder={m.detailsPlaceholder}
                className="w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm text-[var(--ms-ink)]"
              />
            )}
          </div>
        ))}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--ms-muted)]">
            {baseline?.lastReviewedAt
              ? `${m.lastReviewed}: ${new Date(baseline.lastReviewedAt).toLocaleString()}`
              : ""}
          </p>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
          >
            {saving ? messages.common.saving : messages.common.save}
          </button>
        </div>
      </form>

      {/* Update History */}
      <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6">
        <div className="flex items-center gap-2">
          <Clock className="h-4.5 w-4.5 text-[#0D9488]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[var(--ms-ink)]">
            {m.historyTitle}
          </h2>
        </div>
        {history.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--ms-muted)]">
            {m.historyEmpty}
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {history.map((ev) => (
              <li
                key={ev.id}
                className="rounded-xl bg-[var(--ms-surface-subtle)] px-4 py-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ms-ink)]">
                    {Array.isArray(ev.changedCategories) &&
                    ev.changedCategories.length > 0
                      ? ev.changedCategories.join(", ")
                      : ev.provenanceLabel}
                  </span>
                  <span className="text-[var(--ms-muted)]">
                    {new Date(ev.occurredAt).toLocaleString()}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title={m.saveConfirmTitle}
        body={m.saveConfirmBody}
        confirmLabel={messages.common.confirm}
        cancelLabel={messages.common.cancel}
        busy={saving}
        onConfirm={() => void handleConfirmedSave()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}

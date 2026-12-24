"use client";

import { AlertTriangle, Clock, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { isAbortError } from "@/lib/api/patient-client";
import {
  fetchGuardianHistoryApi,
  fetchGuardianRelationshipsApi,
  reportGuardianDisputeApi,
  requestAdditionalGuardianApi,
  type GuardianRelationshipDto,
  type GuardianVerificationEventDto,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import {
  ConfirmDialog,
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

export function GuardiansPanel() {
  const { locale, messages, pushToast, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.guardians;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [relationships, setRelationships] = useState<
    readonly GuardianRelationshipDto[]
  >([]);
  const [selectedRelId, setSelectedRelId] = useState<string | null>(null);
  const [history, setHistory] = useState<
    readonly GuardianVerificationEventDto[]
  >([]);

  // Additional guardian request form
  const [minorId, setMinorId] = useState("");
  const [relType, setRelType] = useState("MOTHER");
  const [scope, setScope] = useState("EMERGENCY_AND_CARE");
  const [evidence, setEvidence] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Dispute state
  const [disputeTargetId, setDisputeTargetId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputing, setDisputing] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const list = await fetchGuardianRelationshipsApi(signal);
        setRelationships(list);
        const firstId = list[0]?.id ?? null;
        setSelectedRelId((prev) =>
          prev && list.some((r) => r.id === prev) ? prev : firstId,
        );
        if (firstId) {
          const hist = await fetchGuardianHistoryApi(firstId, signal).catch(
            () => [],
          );
          setHistory(hist);
        } else {
          setHistory([]);
        }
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

  const handleSelectRelationship = async (relId: string) => {
    setSelectedRelId(relId);
    try {
      const hist = await fetchGuardianHistoryApi(relId);
      setHistory(hist);
    } catch (err) {
      setError(formatApiError(err));
    }
  };

  const handleRequestAdditional = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await requestAdditionalGuardianApi({
        minorPatientId: minorId.trim(),
        relationshipType: relType,
        authorityScope: scope,
        verificationEvidenceNote: evidence.trim(),
      });
      setMinorId("");
      setEvidence("");
      pushToast("success", m.requestedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmedDispute = async () => {
    if (!disputeTargetId || disputing || disputeReason.trim().length < 8) return;
    setDisputing(true);
    setError(null);
    try {
      await reportGuardianDisputeApi(disputeTargetId, disputeReason.trim());
      setDisputeTargetId(null);
      setDisputeReason("");
      pushToast("success", m.disputedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      setDisputeTargetId(null);
      pushToast("error", msg);
    } finally {
      setDisputing(false);
    }
  };

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
          {m.title}
        </h1>
        <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]"
          aria-hidden="true"
        />
        <p>{m.governanceNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load(undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {/* Guardian relationships list */}
      <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.relationshipsTitle}
        </h2>
        {relationships.length === 0 ? (
          <div className="mt-4">
            <EmptyStateCard title={m.emptyTitle} body={m.emptyBody} />
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {relationships.map((rel) => {
              const selected = rel.id === selectedRelId;
              return (
                <li
                  key={rel.id}
                  className={`rounded-xl border p-4 ${
                    selected
                      ? "border-[#0D9488] bg-teal-600/5"
                      : "border-[var(--ms-border)] bg-[var(--ms-bg)]"
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[var(--ms-ink)]">
                        {pm.labels.guardianTypes[rel.relationshipType] ??
                          rel.relationshipType}{" "}
                        ·{" "}
                        <span className="text-[#0D9488]">
                          {pm.labels.guardianStatuses[rel.verificationStatus] ??
                            rel.verificationStatus}
                        </span>
                      </p>
                      <p className="text-xs text-[var(--ms-muted)]">
                        {pm.labels.guardianScopes[rel.authorityScope] ??
                          rel.authorityScope}
                        {rel.isDisputed ? " · DISPUTED" : ""}
                        {rel.expiresAt
                          ? ` · Expires ${new Date(rel.expiresAt).toLocaleDateString()}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSelectRelationship(rel.id)}
                        className="rounded-lg border border-[var(--ms-border)] px-3 py-1.5 text-xs font-medium text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                      >
                        {m.timelineTitle}
                      </button>
                      {!rel.isDisputed && rel.verificationStatus !== "REVOKED" && (
                        <button
                          type="button"
                          onClick={() => {
                            setDisputeReason("");
                            setDisputeTargetId(rel.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50 dark:border-amber-900 dark:text-amber-300"
                        >
                          <AlertTriangle
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>{m.disputeButton}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Verification history timeline */}
      {selectedRelId && (
        <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
          <div className="flex items-center gap-2">
            <Clock className="h-4.5 w-4.5 text-[#0D9488]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--ms-ink)]">
              {m.timelineTitle}
            </h2>
          </div>
          {history.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--ms-muted)]">—</p>
          ) : (
            <ol className="mt-4 space-y-2.5">
              {history.map((ev) => (
                <li
                  key={ev.id}
                  className="rounded-xl bg-[var(--ms-surface-subtle)] px-4 py-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ms-ink)]">
                      {ev.toStatus
                        ? (pm.labels.guardianStatuses[ev.toStatus] ??
                          ev.toStatus)
                        : ev.eventType}
                    </span>
                    <span className="text-[var(--ms-muted)]">
                      {new Date(ev.occurredAt).toLocaleString()}
                    </span>
                  </div>
                  {ev.reason && (
                    <p className="mt-1 text-[var(--ms-muted)]">{ev.reason}</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/* Request additional guardian authority */}
      <form
        onSubmit={handleRequestAdditional}
        className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
      >
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.requestTitle}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="guard-minor-id"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {m.minorIdLabel}
            </label>
            <input
              id="guard-minor-id"
              type="text"
              required
              value={minorId}
              onChange={(e) => setMinorId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="guard-rel-type"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {pm.dependents.relationshipLabel}
            </label>
            <select
              id="guard-rel-type"
              value={relType}
              onChange={(e) => setRelType(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              {Object.entries(pm.labels.guardianTypes).map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="guard-scope"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {pm.dependents.scopeLabel}
            </label>
            <select
              id="guard-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            >
              {Object.entries(pm.labels.guardianScopes).map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="guard-evidence"
              className="block text-sm font-medium text-[var(--ms-ink)]"
            >
              {pm.dependents.evidenceLabel}
            </label>
            <input
              id="guard-evidence"
              type="text"
              required
              minLength={5}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
          >
            {submitting ? messages.common.saving : m.requestButton}
          </button>
        </div>
      </form>

      {/* Dispute modal with reason input */}
      {disputeTargetId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispute-dialog-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setDisputeTargetId(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6 shadow-xl">
            <h2
              id="dispute-dialog-title"
              className="text-lg font-semibold text-[var(--ms-ink)]"
            >
              {m.disputeConfirmTitle}
            </h2>
            <p className="mt-2 text-sm text-[var(--ms-muted)]">
              {m.disputeConfirmBody}
            </p>
            <label
              htmlFor="dispute-reason-input"
              className="mt-4 block text-xs font-medium text-[var(--ms-ink)]"
            >
              {m.disputeReasonLabel}
            </label>
            <input
              id="dispute-reason-input"
              type="text"
              required
              minLength={8}
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisputeTargetId(null)}
                className="rounded-xl border border-[var(--ms-border)] px-4 py-2 text-sm font-medium text-[var(--ms-ink)]"
              >
                {messages.common.cancel}
              </button>
              <button
                type="button"
                disabled={disputing || disputeReason.trim().length < 8}
                onClick={() => void handleConfirmedDispute()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {messages.common.confirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keep ConfirmDialog imported clean if needed */}
      <ConfirmDialog
        open={false}
        title=""
        body=""
        confirmLabel=""
        cancelLabel=""
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    </div>
  );
}

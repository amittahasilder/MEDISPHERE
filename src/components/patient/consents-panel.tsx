"use client";

import Link from "next/link";
import { Lock, ShieldCheck, XCircle } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchMyPatientProfile, isAbortError } from "@/lib/api/patient-client";
import {
  fetchCaregiverRelationshipsFull,
  fetchConsentsByStatusApi,
  grantConsentApi,
  revokeAllRecipientConsentsApi,
  revokeConsentApi,
  type CaregiverRelationshipFullDto,
  type ConsentGrantFullDto,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

const CATEGORY_KEYS = [
  "BLOOD_GROUP",
  "ALLERGIES",
  "MEDICATIONS",
  "CONDITIONS",
  "EMERGENCY_NOTES",
] as const;

const PURPOSE_KEYS = [
  "EMERGENCY_PROFILE_VIEW",
  "CARE_COORDINATION",
  "FAMILY_WELLNESS_SUMMARY",
  "PROFILE_VIEW",
] as const;

export function ConsentsPanel() {
  const { locale, messages, pushToast, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.consents;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [caregivers, setCaregivers] = useState<
    readonly CaregiverRelationshipFullDto[]
  >([]);
  const [activeConsents, setActiveConsents] = useState<
    readonly ConsentGrantFullDto[]
  >([]);
  const [historyConsents, setHistoryConsents] = useState<
    readonly ConsentGrantFullDto[]
  >([]);
  const [tab, setTab] = useState<"ACTIVE" | "HISTORICAL">("ACTIVE");

  // Explicit opt-in form (NO categories preselected!)
  const [recipientUserId, setRecipientUserId] = useState("");
  const [purpose, setPurpose] = useState<string>("EMERGENCY_PROFILE_VIEW");
  const [selectedCategories, setSelectedCategories] = useState<
    readonly string[]
  >([]);
  const [expiresAt, setExpiresAt] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Revoke modal
  const [revokeModal, setRevokeModal] = useState<
    | { readonly kind: "SINGLE"; readonly consentId: string }
    | { readonly kind: "ALL_FOR_RECIPIENT"; readonly granteeUserId: string }
    | null
  >(null);
  const [revokeReason, setRevokeReason] = useState("");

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
        const [cgs, active, hist] = await Promise.all([
          fetchCaregiverRelationshipsFull(id, signal).catch(() => []),
          fetchConsentsByStatusApi(id, "ACTIVE", signal).catch(() => []),
          fetchConsentsByStatusApi(id, "HISTORICAL", signal).catch(() => []),
        ]);
        const activeCgs = cgs.filter((c) => c.status === "ACTIVE");
        setCaregivers(activeCgs);
        setActiveConsents(active);
        setHistoryConsents(hist);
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

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const handleOpenReview = (e: FormEvent) => {
    e.preventDefault();
    if (!recipientUserId || selectedCategories.length === 0) return;
    setReviewOpen(true);
  };

  const handleConfirmGrant = async () => {
    if (!patientId || busy || !recipientUserId || selectedCategories.length === 0)
      return;
    setBusy(true);
    setError(null);
    try {
      await grantConsentApi(patientId, {
        granteeType: "CAREGIVER_USER",
        granteeUserId: recipientUserId,
        purpose,
        allowedCategories: selectedCategories,
        ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString() } : {}),
      });
      setReviewOpen(false);
      setSelectedCategories([]);
      setExpiresAt("");
      pushToast("success", m.grantedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      setReviewOpen(false);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!patientId || !revokeModal || busy || revokeReason.trim().length < 5)
      return;
    setBusy(true);
    setError(null);
    try {
      if (revokeModal.kind === "SINGLE") {
        await revokeConsentApi(
          patientId,
          revokeModal.consentId,
          revokeReason.trim(),
        );
        pushToast("success", m.revokedToast);
      } else {
        await revokeAllRecipientConsentsApi(
          patientId,
          revokeModal.granteeUserId,
          revokeReason.trim(),
        );
        pushToast("success", m.revokedAllToast);
      }
      setRevokeModal(null);
      setRevokeReason("");
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      setRevokeModal(null);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton />;

  if (!patientId) {
    return (
      <EmptyStateCard
        title={messages.common.noProfileTitle}
        body={messages.common.noProfileBody}
        action={
          <Link
            href="/patient/profile"
            className="rounded-xl bg-[#0D9488] px-4 py-2.5 text-sm font-semibold text-white"
          >
            {messages.common.createProfileCta}
          </Link>
        }
      />
    );
  }

  const selectedCaregiver = caregivers.find(
    (c) => c.caregiverUserId === recipientUserId,
  );
  const shownConsents = tab === "ACTIVE" ? activeConsents : historyConsents;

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
        <p>{m.safetyFloorNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load(undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {/* Explicit opt-in consent creation */}
      <form
        onSubmit={handleOpenReview}
        className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
      >
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.createTitle}
        </h2>

        {caregivers.length === 0 ? (
          <p className="text-sm text-[var(--ms-muted)]">
            {m.noRecipientsHint}{" "}
            <Link
              href="/patient/caregivers"
              className="font-semibold text-[#0D9488] underline"
            >
              {messages.nav.caregivers}
            </Link>
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="consent-recipient"
                  className="block text-sm font-medium text-[var(--ms-ink)]"
                >
                  {m.recipientLabel}
                </label>
                <select
                  id="consent-recipient"
                  required
                  value={recipientUserId}
                  onChange={(e) => setRecipientUserId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
                >
                  <option value="">—</option>
                  {caregivers.map((cg) => (
                    <option key={cg.id} value={cg.caregiverUserId}>
                      {cg.relationshipLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="consent-purpose"
                  className="block text-sm font-medium text-[var(--ms-ink)]"
                >
                  {m.purposeLabel}
                </label>
                <select
                  id="consent-purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
                >
                  {PURPOSE_KEYS.map((p) => (
                    <option key={p} value={p}>
                      {pm.labels.consentPurposes[p] ?? p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="consent-expires"
                  className="block text-sm font-medium text-[var(--ms-ink)]"
                >
                  {m.expiresAtLabel}
                </label>
                <input
                  id="consent-expires"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--ms-ink)]">
                {m.categoriesLabel}
              </legend>
              <p className="text-xs text-[var(--ms-muted)]">
                {m.categoriesHint}
              </p>
              <div className="grid gap-2 pt-1 sm:grid-cols-3">
                {CATEGORY_KEYS.map((cat) => {
                  const checked = selectedCategories.includes(cat);
                  return (
                    <label
                      key={cat}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${
                        checked
                          ? "border-[#0D9488] bg-teal-600/10 font-semibold text-teal-800 dark:text-teal-200"
                          : "border-[var(--ms-border)] bg-[var(--ms-bg)] text-[var(--ms-ink)]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(cat)}
                        className="h-4 w-4 rounded accent-[#0D9488]"
                      />
                      <span>{pm.labels.consentCategories[cat] ?? cat}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!recipientUserId || selectedCategories.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>{m.reviewButton}</span>
              </button>
            </div>
          </>
        )}
      </form>

      {/* Active / Historical Consents Tabs */}
      <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
        <div className="flex flex-wrap gap-2 border-b border-[var(--ms-border)] pb-3">
          <button
            type="button"
            onClick={() => setTab("ACTIVE")}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${
              tab === "ACTIVE"
                ? "bg-[#0D9488] text-white"
                : "text-[var(--ms-muted)] hover:bg-[var(--ms-surface-subtle)]"
            }`}
          >
            {m.activeTab} ({activeConsents.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("HISTORICAL")}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold ${
              tab === "HISTORICAL"
                ? "bg-[#0D9488] text-white"
                : "text-[var(--ms-muted)] hover:bg-[var(--ms-surface-subtle)]"
            }`}
          >
            {m.historyTab} ({historyConsents.length})
          </button>
        </div>

        {shownConsents.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--ms-muted)]">
            {tab === "ACTIVE" ? m.emptyActive : m.emptyHistory}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--ms-border)]">
            {shownConsents.map((grant) => (
              <li
                key={grant.id}
                className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[var(--ms-ink)]">
                    {pm.labels.consentPurposes[grant.purpose] ?? grant.purpose}{" "}
                    ·{" "}
                    <span className="text-[#0D9488]">
                      {pm.labels.consentStatuses[grant.status] ?? grant.status}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--ms-muted)]">
                    {grant.allowedCategories
                      .map((c) => pm.labels.consentCategories[c] ?? c)
                      .join(", ")}
                  </p>
                  <p className="text-[11px] text-[var(--ms-muted)]">
                    {grant.expiresAt
                      ? new Date(grant.expiresAt).toLocaleDateString()
                      : m.untilRevoked}
                  </p>
                </div>
                {grant.status === "ACTIVE" && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRevokeReason("");
                        setRevokeModal({ kind: "SINGLE", consentId: grant.id });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{m.revokeOneButton}</span>
                    </button>
                    {grant.granteeUserId && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevokeReason("");
                          setRevokeModal({
                            kind: "ALL_FOR_RECIPIENT",
                            granteeUserId: grant.granteeUserId!,
                          });
                        }}
                        className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                      >
                        {m.revokeAllRecipientButton}
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Consent Review Confirmation Dialog (5 mandatory disclosures) */}
      {reviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="consent-review-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setReviewOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6 shadow-xl">
            <h2
              id="consent-review-title"
              className="text-lg font-bold text-[var(--ms-ink)]"
            >
              {m.reviewTitle}
            </h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                  {m.reviewWho}
                </dt>
                <dd className="mt-0.5 font-semibold text-[var(--ms-ink)]">
                  {selectedCaregiver?.relationshipLabel ?? recipientUserId}
                </dd>
              </div>
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                  {m.reviewWhat}
                </dt>
                <dd className="mt-0.5 font-semibold text-[var(--ms-ink)]">
                  {selectedCategories
                    .map((c) => pm.labels.consentCategories[c] ?? c)
                    .join(", ")}
                </dd>
              </div>
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                  {m.reviewWhy}
                </dt>
                <dd className="mt-0.5 font-semibold text-[var(--ms-ink)]">
                  {pm.labels.consentPurposes[purpose] ?? purpose}
                </dd>
              </div>
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                  {m.reviewDuration}
                </dt>
                <dd className="mt-0.5 text-[var(--ms-ink)]">
                  {expiresAt || m.untilRevoked}
                </dd>
              </div>
              <div className="rounded-xl bg-[var(--ms-surface-subtle)] p-3">
                <dt className="text-xs font-semibold text-[var(--ms-muted)]">
                  {m.reviewHowToRevoke}
                </dt>
                <dd className="mt-0.5 text-xs text-[var(--ms-muted)]">
                  {m.reviewRevokeExplanation}
                </dd>
              </div>
            </dl>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="rounded-xl border border-[var(--ms-border)] px-4 py-2 text-sm font-medium text-[var(--ms-ink)]"
              >
                {messages.common.cancel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmGrant()}
                className="rounded-xl bg-[#0D9488] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
              >
                {m.confirmGrantButton}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revoke confirmation dialog */}
      {revokeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="consent-revoke-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setRevokeModal(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6 shadow-xl">
            <h2
              id="consent-revoke-title"
              className="text-lg font-semibold text-[var(--ms-ink)]"
            >
              {m.revokeConfirmTitle}
            </h2>
            <p className="mt-2 text-sm text-[var(--ms-muted)]">
              {m.revokeConfirmBody}
            </p>
            <label
              htmlFor="consent-revoke-reason"
              className="mt-4 block text-xs font-medium text-[var(--ms-ink)]"
            >
              {m.revokeReasonLabel}
            </label>
            <input
              id="consent-revoke-reason"
              type="text"
              required
              minLength={5}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeModal(null)}
                className="rounded-xl border border-[var(--ms-border)] px-4 py-2 text-sm font-medium text-[var(--ms-ink)]"
              >
                {messages.common.cancel}
              </button>
              <button
                type="button"
                disabled={busy || revokeReason.trim().length < 5}
                onClick={() => void handleConfirmRevoke()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {messages.common.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

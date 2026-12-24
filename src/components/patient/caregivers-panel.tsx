"use client";

import Link from "next/link";
import { Clock, HandHeart, Lock, PauseCircle, XCircle } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { fetchMyPatientProfile, isAbortError } from "@/lib/api/patient-client";
import {
  acceptCaregiverInvitationApi,
  fetchCaregiverHistoryApi,
  fetchCaregiverOutboundInvitations,
  fetchCaregiverRelationshipsFull,
  fetchMyIncomingCaregiverInvitations,
  rejectCaregiverInvitationApi,
  revokeCaregiverApi,
  revokeCaregiverInvitationApi,
  sendCaregiverInvitationApi,
  suspendCaregiverApi,
  type CaregiverEventDto,
  type CaregiverInvitationDto,
  type CaregiverRelationshipFullDto,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

export function CaregiversPanel() {
  const { locale, messages, pushToast, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.caregivers;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [relationships, setRelationships] = useState<
    readonly CaregiverRelationshipFullDto[]
  >([]);
  const [outboundInvs, setOutboundInvs] = useState<
    readonly CaregiverInvitationDto[]
  >([]);
  const [incomingInvs, setIncomingInvs] = useState<
    readonly CaregiverInvitationDto[]
  >([]);
  const [historyRelId, setHistoryRelId] = useState<string | null>(null);
  const [history, setHistory] = useState<readonly CaregiverEventDto[]>([]);

  // Invite form
  const [email, setEmail] = useState("");
  const [relLabel, setRelLabel] = useState("");
  const [scope, setScope] = useState("CARE_COORDINATION");
  const [acceptToken, setAcceptToken] = useState("");
  const [busy, setBusy] = useState(false);

  // Suspend / Revoke modal
  const [modalAction, setModalAction] = useState<{
    readonly kind: "SUSPEND" | "REVOKE";
    readonly relId: string;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const [me, incoming] = await Promise.all([
          fetchMyPatientProfile(signal),
          fetchMyIncomingCaregiverInvitations(signal).catch(() => []),
        ]);
        setIncomingInvs(incoming);
        if (!me) {
          setPatientId(null);
          setRelationships([]);
          setOutboundInvs([]);
          setError(null);
          return;
        }
        const id = me.profile.id;
        setPatientId(id);
        const [rels, sent] = await Promise.all([
          fetchCaregiverRelationshipsFull(id, signal).catch(() => []),
          fetchCaregiverOutboundInvitations(id, signal).catch(() => []),
        ]);
        setRelationships(rels);
        setOutboundInvs(sent);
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

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!patientId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await sendCaregiverInvitationApi(patientId, {
        invitedEmail: email.trim(),
        relationshipLabel: relLabel.trim(),
        proposedScope: scope,
      });
      setEmail("");
      setRelLabel("");
      pushToast("success", m.invitedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleAccept = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || acceptToken.trim().length < 20) return;
    setBusy(true);
    setError(null);
    try {
      await acceptCaregiverInvitationApi(acceptToken.trim());
      setAcceptToken("");
      pushToast("success", m.acceptedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRejectIncoming = async (invitationId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rejectCaregiverInvitationApi(invitationId);
      pushToast("success", m.rejectedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInvite = async (invitationId: string) => {
    if (!patientId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await revokeCaregiverInvitationApi(patientId, invitationId);
      pushToast("success", m.inviteRevokedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRelAction = async () => {
    if (!patientId || !modalAction || busy || actionReason.trim().length < 5)
      return;
    setBusy(true);
    setError(null);
    try {
      if (modalAction.kind === "SUSPEND") {
        await suspendCaregiverApi(
          patientId,
          modalAction.relId,
          actionReason.trim(),
        );
        pushToast("success", m.suspendedToast);
      } else {
        await revokeCaregiverApi(
          patientId,
          modalAction.relId,
          actionReason.trim(),
        );
        pushToast("success", m.revokedToast);
      }
      setModalAction(null);
      setActionReason("");
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      setModalAction(null);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleViewHistory = async (relId: string) => {
    if (!patientId) return;
    setHistoryRelId(relId);
    try {
      const events = await fetchCaregiverHistoryApi(patientId, relId);
      setHistory(events);
    } catch (err) {
      setError(formatApiError(err));
    }
  };

  if (loading) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
            {m.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
        </div>
        <Link
          href="/patient/consents"
          className="inline-flex items-center gap-2 self-start rounded-xl bg-[#0D9488] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F766E] sm:self-auto"
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          <span>{m.manageConsentsLink}</span>
        </Link>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
        <HandHeart className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>{m.noAutoAccessNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load(undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {/* Patient-side caregiver management */}
      {patientId && (
        <>
          <form
            onSubmit={handleInvite}
            className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
          >
            <h2 className="text-base font-semibold text-[var(--ms-ink)]">
              {m.inviteTitle}
            </h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cg-invite-email"
                  className="block text-sm font-medium text-[var(--ms-ink)]"
                >
                  {m.emailLabel}
                </label>
                <input
                  id="cg-invite-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="cg-invite-label"
                  className="block text-sm font-medium text-[var(--ms-ink)]"
                >
                  {m.relationshipLabel}
                </label>
                <input
                  id="cg-invite-label"
                  type="text"
                  required
                  minLength={2}
                  value={relLabel}
                  onChange={(e) => setRelLabel(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="cg-invite-scope"
                  className="block text-sm font-medium text-[var(--ms-ink)]"
                >
                  {m.scopeLabel}
                </label>
                <select
                  id="cg-invite-scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
                >
                  {Object.entries(pm.labels.caregiverScopes).map(([val, lbl]) => (
                    <option key={val} value={val}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
              >
                {m.inviteButton}
              </button>
            </div>
          </form>

          {/* Active & historical relationships */}
          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <h2 className="text-base font-semibold text-[var(--ms-ink)]">
              {m.activeTitle}
            </h2>
            {relationships.length === 0 ? (
              <div className="mt-4">
                <EmptyStateCard title={m.emptyActive} body="" />
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--ms-border)]">
                {relationships.map((rel) => (
                  <li
                    key={rel.id}
                    className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--ms-ink)]">
                        {rel.relationshipLabel} ·{" "}
                        <span className="text-[#0D9488]">
                          {pm.labels.caregiverStatuses[rel.status] ?? rel.status}
                        </span>
                      </p>
                      <p className="text-xs text-[var(--ms-muted)]">
                        {pm.labels.caregiverScopes[rel.scope] ?? rel.scope}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleViewHistory(rel.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--ms-border)] px-3 py-1.5 text-xs font-medium text-[var(--ms-ink)]"
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{m.historyTitle}</span>
                      </button>
                      {rel.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionReason("");
                            setModalAction({ kind: "SUSPEND", relId: rel.id });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-800 dark:border-amber-900 dark:text-amber-300"
                        >
                          <PauseCircle
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>{m.suspendButton}</span>
                        </button>
                      )}
                      {rel.status !== "REVOKED" && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionReason("");
                            setModalAction({ kind: "REVOKE", relId: rel.id });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:text-rose-300"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{m.revokeButton}</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {historyRelId && (
            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                {m.historyTitle}
              </h2>
              <ul className="mt-3 space-y-2">
                {history.map((ev) => (
                  <li
                    key={ev.id}
                    className="rounded-xl bg-[var(--ms-surface-subtle)] px-4 py-2.5 text-xs"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-[var(--ms-ink)]">
                        {ev.toStatus
                          ? (pm.labels.caregiverStatuses[ev.toStatus] ??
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
              </ul>
            </section>
          )}

          {/* Pending sent caregiver invitations */}
          {outboundInvs.length > 0 && (
            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <h2 className="text-base font-semibold text-[var(--ms-ink)]">
                {m.pendingSentTitle}
              </h2>
              <ul className="mt-3 divide-y divide-[var(--ms-border)]">
                {outboundInvs.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[var(--ms-ink)]">
                        {inv.invitedEmail} ({inv.relationshipLabel})
                      </p>
                      <p className="text-xs text-[var(--ms-muted)]">
                        {pm.labels.caregiverStatuses[inv.status] ?? inv.status} ·{" "}
                        {new Date(inv.expiresAt).toLocaleString()}
                      </p>
                    </div>
                    {inv.status === "PENDING" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRevokeInvite(inv.id)}
                        className="self-start rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:text-rose-300 sm:self-auto"
                      >
                        {m.revokeInviteButton}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* Caregiver-side accept token & incoming invitations */}
      <form
        onSubmit={handleAccept}
        className="space-y-3 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5"
      >
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.acceptTokenTitle}
        </h2>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            id="cg-accept-token"
            type="text"
            required
            minLength={20}
            value={acceptToken}
            onChange={(e) => setAcceptToken(e.target.value)}
            placeholder={m.tokenPlaceholder}
            aria-label={m.acceptTokenTitle}
            className="flex-1 rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
          >
            {m.acceptButton}
          </button>
        </div>
      </form>

      {incomingInvs.length > 0 && (
        <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
          <h2 className="text-base font-semibold text-[var(--ms-ink)]">
            {m.incomingTitle}
          </h2>
          <ul className="mt-3 divide-y divide-[var(--ms-border)]">
            {incomingInvs.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--ms-ink)]">
                    {inv.relationshipLabel}
                  </p>
                  <p className="text-xs text-[var(--ms-muted)]">
                    {pm.labels.caregiverScopes[inv.proposedScope] ??
                      inv.proposedScope}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRejectIncoming(inv.id)}
                  className="self-start rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:text-rose-300 sm:self-auto"
                >
                  {m.rejectButton}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Suspend/Revoke confirmation modal */}
      {modalAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cg-action-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setModalAction(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6 shadow-xl">
            <h2
              id="cg-action-title"
              className="text-lg font-semibold text-[var(--ms-ink)]"
            >
              {modalAction.kind === "SUSPEND"
                ? m.suspendConfirmTitle
                : m.revokeConfirmTitle}
            </h2>
            <p className="mt-2 text-sm text-[var(--ms-muted)]">
              {modalAction.kind === "SUSPEND"
                ? m.suspendConfirmBody
                : m.revokeConfirmBody}
            </p>
            <label
              htmlFor="cg-action-reason"
              className="mt-4 block text-xs font-medium text-[var(--ms-ink)]"
            >
              {m.reasonLabel}
            </label>
            <input
              id="cg-action-reason"
              type="text"
              required
              minLength={5}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-xl border border-[var(--ms-border)] px-4 py-2 text-sm font-medium text-[var(--ms-ink)]"
              >
                {messages.common.cancel}
              </button>
              <button
                type="button"
                disabled={busy || actionReason.trim().length < 5}
                onClick={() => void handleConfirmRelAction()}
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

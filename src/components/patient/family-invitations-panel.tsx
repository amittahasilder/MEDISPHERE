"use client";

import { Mail, RefreshCw, Shield, XCircle } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { isAbortError } from "@/lib/api/patient-client";
import {
  acceptFamilyInvitationApi,
  fetchFamilyOutboundInvitations,
  fetchMyFamilies,
  fetchMyIncomingFamilyInvitations,
  rejectFamilyInvitationApi,
  resendFamilyInvitationApi,
  revokeFamilyInvitationApi,
  sendFamilyInvitationApi,
  type FamilyInvitationDto,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import { ErrorBanner, PageSkeleton, usePatientShell } from "./patient-shell";

export function FamilyInvitationsPanel() {
  const { locale, messages, pushToast, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.familyInvitations;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [organizerFamilyId, setOrganizerFamilyId] = useState<string | null>(
    null,
  );
  const [outbound, setOutbound] = useState<readonly FamilyInvitationDto[]>([]);
  const [inbound, setInbound] = useState<readonly FamilyInvitationDto[]>([]);

  const [invitedEmail, setInvitedEmail] = useState("");
  const [invitedRole, setInvitedRole] = useState("ADULT_MEMBER");
  const [acceptToken, setAcceptToken] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const [fams, incoming] = await Promise.all([
          fetchMyFamilies(signal),
          fetchMyIncomingFamilyInvitations(signal).catch(() => []),
        ]);
        setInbound(incoming);

        const ownGroup = fams.find(
          (f) =>
            f.role === "FAMILY_OWNER" && f.familyGroup.status === "ACTIVE",
        );
        if (ownGroup) {
          setOrganizerFamilyId(ownGroup.familyGroup.id);
          const sent = await fetchFamilyOutboundInvitations(
            ownGroup.familyGroup.id,
            signal,
          ).catch(() => []);
          setOutbound(sent);
        } else {
          setOrganizerFamilyId(null);
          setOutbound([]);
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

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!organizerFamilyId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await sendFamilyInvitationApi(organizerFamilyId, {
        invitedEmail: invitedEmail.trim(),
        invitedRole,
      });
      setInvitedEmail("");
      pushToast("success", m.sentToast);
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
      await acceptFamilyInvitationApi(acceptToken.trim());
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

  const handleReject = async (invitationId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await rejectFamilyInvitationApi(invitationId);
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

  const handleResend = async (invitationId: string) => {
    if (!organizerFamilyId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await resendFamilyInvitationApi(organizerFamilyId, invitationId);
      pushToast("success", m.resentToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (invitationId: string) => {
    if (!organizerFamilyId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await revokeFamilyInvitationApi(organizerFamilyId, invitationId);
      pushToast("success", m.revokedToast);
      await load(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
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
        <Shield
          className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]"
          aria-hidden="true"
        />
        <p>{m.deliveryNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load(undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {organizerFamilyId && (
        <form
          onSubmit={handleSend}
          className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
        >
          <h2 className="text-base font-semibold text-[var(--ms-ink)]">
            {m.sendTitle}
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="fam-inv-email"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.emailLabel}
              </label>
              <input
                id="fam-inv-email"
                type="email"
                required
                value={invitedEmail}
                onChange={(e) => setInvitedEmail(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="fam-inv-role"
                className="block text-sm font-medium text-[var(--ms-ink)]"
              >
                {m.roleLabel}
              </label>
              <select
                id="fam-inv-role"
                value={invitedRole}
                onChange={(e) => setInvitedRole(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              >
                <option value="ADULT_MEMBER">
                  {pm.labels.familyRoles.ADULT_MEMBER}
                </option>
                <option value="SENIOR_MEMBER">
                  {pm.labels.familyRoles.SENIOR_MEMBER}
                </option>
                <option value="FAMILY_ADMIN">
                  {pm.labels.familyRoles.FAMILY_ADMIN}
                </option>
              </select>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
            >
              <Mail className="h-4 w-4" aria-hidden="true" />
              <span>{m.sendButton}</span>
            </button>
          </div>
        </form>
      )}

      {/* Sent invitations */}
      {organizerFamilyId && (
        <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
          <h2 className="text-base font-semibold text-[var(--ms-ink)]">
            {m.pendingOutboundTitle}
          </h2>
          {outbound.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--ms-muted)]">
              {m.emptyOutbound}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--ms-border)]">
              {outbound.map((inv) => (
                <li
                  key={inv.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--ms-ink)]">
                      {inv.invitedEmail}
                    </p>
                    <p className="text-xs text-[var(--ms-muted)]">
                      {pm.labels.familyRoles[inv.invitedRole] ?? inv.invitedRole}{" "}
                      · {pm.labels.familyStatuses[inv.status] ?? inv.status} ·{" "}
                      {m.expiresLabel}:{" "}
                      {new Date(inv.expiresAt).toLocaleString()}
                    </p>
                  </div>
                  {inv.status === "PENDING" && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResend(inv.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--ms-border)] px-3 py-1.5 text-xs font-medium text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{m.resendButton}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRevoke(inv.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{m.revokeButton}</span>
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Accept by token */}
      <form
        onSubmit={handleAccept}
        className="space-y-3 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5"
      >
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.acceptByTokenTitle}
        </h2>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            id="fam-accept-token"
            type="text"
            required
            minLength={20}
            value={acceptToken}
            onChange={(e) => setAcceptToken(e.target.value)}
            placeholder={m.tokenPlaceholder}
            aria-label={m.acceptByTokenTitle}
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

      {/* Incoming invitations */}
      <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
        <h2 className="text-base font-semibold text-[var(--ms-ink)]">
          {m.pendingInboundTitle}
        </h2>
        {inbound.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--ms-muted)]">{m.emptyInbound}</p>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--ms-border)]">
            {inbound.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--ms-ink)]">
                    {pm.labels.familyRoles[inv.invitedRole] ?? inv.invitedRole}
                  </p>
                  <p className="text-xs text-[var(--ms-muted)]">
                    {pm.labels.familyStatuses[inv.status] ?? inv.status} ·{" "}
                    {m.expiresLabel}: {new Date(inv.expiresAt).toLocaleString()}
                  </p>
                </div>
                {inv.status === "PENDING" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReject(inv.id)}
                    className="self-start rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 sm:self-auto"
                  >
                    {m.rejectButton}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

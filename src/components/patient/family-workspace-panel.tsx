"use client";

import Link from "next/link";
import {
  Archive,
  ArrowRightLeft,
  LogOut,
  MailPlus,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { isAbortError } from "@/lib/api/patient-client";
import {
  archiveFamilyApi,
  createFamilyApi,
  fetchFamilyDetailApi,
  fetchMyFamilies,
  leaveFamilyApi,
  removeFamilyMemberApi,
  transferFamilyOrganizerApi,
  updateFamilyNameApi,
  type FamilyGroupDetailDto,
  type FamilyMembershipListItem,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import {
  ConfirmDialog,
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

type PendingConfirm =
  | { readonly kind: "REMOVE"; readonly memberId: string }
  | { readonly kind: "TRANSFER"; readonly memberId: string }
  | { readonly kind: "LEAVE" }
  | { readonly kind: "ARCHIVE" };

export function FamilyWorkspacePanel() {
  const { locale, messages, pushToast, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.family;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [families, setFamilies] = useState<readonly FamilyMembershipListItem[]>(
    [],
  );
  const [selectedFamilyId, setSelectedFamilyId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FamilyGroupDetailDto | null>(null);

  const [newName, setNewName] = useState("");
  const [editName, setEditName] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);

  const loadFamilies = useCallback(
    async (signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const list = await fetchMyFamilies(signal);
        setFamilies(list);
        const activeFirst =
          list.find((f) => f.familyGroup.status === "ACTIVE") ?? list[0] ?? null;
        const nextId = activeFirst?.familyGroup.id ?? null;
        setSelectedFamilyId(nextId);
        if (nextId) {
          const det = await fetchFamilyDetailApi(nextId, signal);
          setDetail(det);
          setEditName(det.familyGroup.name);
        } else {
          setDetail(null);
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
        void loadFamilies(controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [loadFamilies]);

  const selectFamily = async (familyId: string) => {
    setSelectedFamilyId(familyId);
    setError(null);
    try {
      const det = await fetchFamilyDetailApi(familyId);
      setDetail(det);
      setEditName(det.familyGroup.name);
      setTransferTargetId("");
    } catch (err) {
      setError(formatApiError(err));
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || newName.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await createFamilyApi(newName.trim());
      setNewName("");
      pushToast("success", m.createdToast);
      await loadFamilies(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !detail || editName.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await updateFamilyNameApi(detail.familyGroup.id, editName.trim());
      pushToast("success", m.renamedToast);
      await loadFamilies(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!detail || !confirmState || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (confirmState.kind === "REMOVE") {
        await removeFamilyMemberApi(detail.familyGroup.id, confirmState.memberId);
        pushToast("success", m.removedToast);
      } else if (confirmState.kind === "TRANSFER") {
        await transferFamilyOrganizerApi(
          detail.familyGroup.id,
          confirmState.memberId,
        );
        pushToast("success", m.transferredToast);
      } else if (confirmState.kind === "LEAVE") {
        await leaveFamilyApi(detail.familyGroup.id);
        pushToast("success", m.leftToast);
      } else if (confirmState.kind === "ARCHIVE") {
        await archiveFamilyApi(detail.familyGroup.id);
        pushToast("success", m.archivedToast);
      }
      setConfirmState(null);
      await loadFamilies(undefined, false);
    } catch (err) {
      const msg = formatApiError(err);
      setError(msg);
      setConfirmState(null);
      pushToast("error", msg);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton />;

  const eligibleTransferTargets =
    detail?.members.filter(
      (mem) =>
        mem.status === "ACTIVE" &&
        mem.role !== "FAMILY_OWNER" &&
        mem.role !== "MINOR_MEMBER",
    ) ?? [];

  const isOrganizer = Boolean(
    detail &&
      (detail.isOrganizer ||
        families.find((f) => f.familyGroup.id === detail.familyGroup.id)
          ?.role === "FAMILY_OWNER"),
  );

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
          href="/patient/family/invitations"
          className="inline-flex items-center gap-2 self-start rounded-xl bg-[#0D9488] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F766E] sm:self-auto"
        >
          <MailPlus className="h-4 w-4" aria-hidden="true" />
          <span>{m.invitationsLink}</span>
        </Link>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]"
          aria-hidden="true"
        />
        <p>{m.noMedicalNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void loadFamilies(undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {/* Family selector if multiple memberships exist */}
      {families.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {families.map((item) => {
            const active = item.familyGroup.id === selectedFamilyId;
            return (
              <button
                key={item.familyGroup.id}
                type="button"
                onClick={() => void selectFamily(item.familyGroup.id)}
                className={`rounded-xl border px-3.5 py-2 text-sm font-medium ${
                  active
                    ? "border-[#0D9488] bg-teal-600/10 text-teal-800 dark:text-teal-200"
                    : "border-[var(--ms-border)] bg-[var(--ms-surface)] text-[var(--ms-ink)]"
                }`}
              >
                {item.familyGroup.name} (
                {pm.labels.familyStatuses[item.familyGroup.status] ??
                  item.familyGroup.status}
                )
              </button>
            );
          })}
        </div>
      )}

      {!detail ? (
        <div className="space-y-4">
          <EmptyStateCard title={m.emptyTitle} body={m.emptyBody} />
          <form
            onSubmit={handleCreate}
            className="space-y-4 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-6"
          >
            <h2 className="text-base font-semibold text-[var(--ms-ink)]">
              {m.createTitle}
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                id="family-create-name"
                type="text"
                required
                minLength={2}
                maxLength={140}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={m.nameLabel}
                aria-label={m.nameLabel}
                className="flex-1 rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F766E] disabled:opacity-60"
              >
                {busy ? messages.common.saving : m.createButton}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Overview & Seat Capacity */}
          <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users
                    className="h-5 w-5 text-[#0D9488]"
                    aria-hidden="true"
                  />
                  <h2 className="text-lg font-bold text-[var(--ms-ink)]">
                    {detail.familyGroup.name}
                  </h2>
                </div>
                <span className="rounded-full bg-[var(--ms-surface-subtle)] px-3 py-1 text-xs font-semibold text-[var(--ms-ink)]">
                  {pm.labels.familyStatuses[detail.familyGroup.status] ??
                    detail.familyGroup.status}
                </span>
              </div>

              {isOrganizer && detail.familyGroup.status === "ACTIVE" && (
                <form
                  onSubmit={handleRename}
                  className="mt-4 flex flex-col gap-2.5 sm:flex-row"
                >
                  <input
                    id="family-rename-input"
                    type="text"
                    required
                    minLength={2}
                    maxLength={140}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    aria-label={m.nameLabel}
                    className="flex-1 rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3.5 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] px-4 py-2 text-sm font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-border)]"
                  >
                    {m.renameButton}
                  </button>
                </form>
              )}
            </section>

            <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
              <h2 className="text-sm font-semibold text-[var(--ms-muted)]">
                {m.seatUsageLabel}
              </h2>
              <p className="mt-2 text-2xl font-bold text-[var(--ms-ink)]">
                {detail.members.filter((x) => x.status === "ACTIVE").length} /{" "}
                {detail.capacity.maxMembers}
              </p>
              <p className="mt-1 text-xs text-[var(--ms-muted)]">
                {detail.capacity.effectiveTierCode ?? "PATIENT_FREE"} ·{" "}
                {m.upgradeHint}
              </p>
            </section>
          </div>

          {/* Authorized Member Directory */}
          <section className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
            <h2 className="text-base font-semibold text-[var(--ms-ink)]">
              {m.directoryTitle}
            </h2>
            <ul className="mt-4 divide-y divide-[var(--ms-border)]">
              {detail.members.map((member) => (
                <li
                  key={member.memberId}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--ms-ink)]">
                      {member.displayName}
                      {member.role === "FAMILY_OWNER" && (
                        <span className="ml-2 rounded-full bg-teal-600/15 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                          {m.organizerBadge}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--ms-muted)]">
                      {pm.labels.familyRoles[member.role] ?? member.role} ·{" "}
                      {pm.labels.familyStatuses[member.status] ?? member.status}
                    </p>
                  </div>
                  {isOrganizer &&
                    detail.familyGroup.status === "ACTIVE" &&
                    member.role !== "FAMILY_OWNER" && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            kind: "REMOVE",
                            memberId: member.memberId,
                          })
                        }
                        className="inline-flex items-center gap-1.5 self-start rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 sm:self-auto"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{m.removeMember}</span>
                      </button>
                    )}
                </li>
              ))}
            </ul>
          </section>

          {/* Organizer Transfer & Lifecycle Controls */}
          {detail.familyGroup.status === "ACTIVE" && (
            <section className="grid gap-4 md:grid-cols-2">
              {isOrganizer && eligibleTransferTargets.length > 0 && (
                <div className="rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
                  <h2 className="text-sm font-semibold text-[var(--ms-ink)]">
                    {m.transferTitle}
                  </h2>
                  <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                    <select
                      aria-label={m.transferTitle}
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      className="flex-1 rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
                    >
                      <option value="">—</option>
                      {eligibleTransferTargets.map((mem) => (
                        <option key={mem.memberId} value={mem.memberId}>
                          {mem.displayName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!transferTargetId}
                      onClick={() =>
                        setConfirmState({
                          kind: "TRANSFER",
                          memberId: transferTargetId,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--ms-border)] px-4 py-2 text-xs font-semibold text-[var(--ms-ink)] hover:bg-[var(--ms-surface-subtle)] disabled:opacity-50"
                    >
                      <ArrowRightLeft
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                      <span>{m.transferButton}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-5">
                {!isOrganizer && (
                  <button
                    type="button"
                    onClick={() => setConfirmState({ kind: "LEAVE" })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{m.leaveButton}</span>
                  </button>
                )}
                {isOrganizer && (
                  <button
                    type="button"
                    onClick={() => setConfirmState({ kind: "ARCHIVE" })}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 px-4 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-900 dark:text-amber-300"
                  >
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{m.archiveButton}</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={
          confirmState?.kind === "REMOVE"
            ? m.removeConfirmTitle
            : confirmState?.kind === "TRANSFER"
              ? m.transferConfirmTitle
              : confirmState?.kind === "LEAVE"
                ? m.leaveConfirmTitle
                : m.archiveConfirmTitle
        }
        body={
          confirmState?.kind === "REMOVE"
            ? m.removeConfirmBody
            : confirmState?.kind === "TRANSFER"
              ? m.transferConfirmBody
              : confirmState?.kind === "LEAVE"
                ? m.leaveConfirmBody
                : m.archiveConfirmBody
        }
        confirmLabel={messages.common.confirm}
        cancelLabel={messages.common.cancel}
        tone={confirmState?.kind === "TRANSFER" ? "primary" : "danger"}
        busy={busy}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
}

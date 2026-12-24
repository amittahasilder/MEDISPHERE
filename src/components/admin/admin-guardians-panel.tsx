"use client";

import { Clock, ShieldAlert, ShieldCheck } from "lucide-react";
import { useCallback, useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import {
  fetchAdminGuardianQueueApi,
  fetchGuardianHistoryApi,
  reviewAdminGuardianApi,
  updateAdminGuardianStatusApi,
  type AdminGuardianQueueItemDto,
  type GuardianVerificationEventDto,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";

const STATUS_FILTERS = [
  "",
  "PENDING_REVIEW",
  "ADDITIONAL_INFO_REQUIRED",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
  "REVOKED",
] as const;

export function AdminGuardiansPanel({
  locale,
  initialQueue,
}: {
  readonly locale: UiLocale;
  readonly initialQueue: readonly AdminGuardianQueueItemDto[];
}) {
  const pm = getPatientPortalMessages(locale);
  const m = pm.adminGuardians;

  const [queue, setQueue] =
    useState<readonly AdminGuardianQueueItemDto[]>(initialQueue);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [reviewNote, setReviewNote] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [historyRelId, setHistoryRelId] = useState<string | null>(null);
  const [history, setHistory] = useState<
    readonly GuardianVerificationEventDto[]
  >([]);

  const refreshQueue = useCallback(async (nextStatus: string) => {
    setErrorMsg(null);
    try {
      const res = await fetchAdminGuardianQueueApi({
        ...(nextStatus ? { status: nextStatus } : {}),
        limit: 30,
        offset: 0,
      });
      setQueue(res.queue);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to load guardian queue.",
      );
    }
  }, []);

  const handleFilterChange = async (nextStatus: string) => {
    setStatusFilter(nextStatus);
    await refreshQueue(nextStatus);
  };

  const handleReview = async (
    relationshipId: string,
    decision: "VERIFY" | "REQUEST_INFO" | "REJECT",
  ) => {
    const note =
      reviewNote.trim().length >= 5
        ? reviewNote.trim()
        : `Compliance decision: ${decision} (synthetic verification)`;
    setBusyId(relationshipId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await reviewAdminGuardianApi(relationshipId, {
        decision,
        reviewNote: note,
      });
      setReviewNote("");
      setSuccessMsg(m.reviewedToast);
      await refreshQueue(statusFilter);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Guardian review failed.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusUpdate = async (
    relationshipId: string,
    action: "SUSPEND" | "REVOKE",
  ) => {
    const reason =
      reviewNote.trim().length >= 5
        ? reviewNote.trim()
        : `Compliance status update: ${action}`;
    setBusyId(relationshipId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await updateAdminGuardianStatusApi(relationshipId, { action, reason });
      setReviewNote("");
      setSuccessMsg(m.statusToast);
      await refreshQueue(statusFilter);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Guardian status update failed.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleLoadHistory = async (relationshipId: string) => {
    setHistoryRelId(relationshipId);
    setErrorMsg(null);
    try {
      const events = await fetchGuardianHistoryApi(relationshipId);
      setHistory(events);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to load event history.",
      );
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {m.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {m.subtitle}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{m.syntheticNotice}</p>
        </div>

        {/* Status filters */}
        <div className="mt-4 flex flex-wrap gap-2">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st || "ALL"}
                type="button"
                onClick={() => void handleFilterChange(st)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  active
                    ? "bg-[#0D9488] text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                }`}
              >
                {st ? (pm.labels.guardianStatuses[st] ?? st) : m.filterAll}
              </button>
            );
          })}
        </div>

        <label className="mt-4 block text-xs font-medium text-slate-700 dark:text-slate-300">
          {m.reviewNoteLabel}
          <input
            id="admin-guardian-note"
            type="text"
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="Synthetic evidence review note or revocation reason"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </label>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
          >
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            {successMsg}
          </div>
        )}

        <div className="mt-5 overflow-x-auto">
          {queue.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              {m.emptyQueue}
            </p>
          ) : (
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                <tr>
                  <th scope="col" className="px-3 py-2.5">
                    Application
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Evidence Note
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {queue.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {pm.labels.guardianTypes[item.relationshipType] ??
                          item.relationshipType}
                      </p>
                      <p className="text-xs text-slate-500">
                        {pm.labels.guardianScopes[item.authorityScope] ??
                          item.authorityScope}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {item.id.slice(0, 8)}…
                      </p>
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                        {pm.labels.guardianStatuses[item.verificationStatus] ??
                          item.verificationStatus}
                      </span>
                      {item.isDisputed && (
                        <span className="ml-1.5 inline-flex rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                          DISPUTED
                        </span>
                      )}
                    </td>
                    <td className="max-w-xs px-3 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {item.verificationEvidenceNote || "—"}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {(item.verificationStatus === "PENDING_REVIEW" ||
                          item.verificationStatus ===
                            "ADDITIONAL_INFO_REQUIRED") && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                void handleReview(item.id, "VERIFY")
                              }
                              className="rounded-lg bg-[#0D9488] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50"
                            >
                              {m.approveButton}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                void handleReview(item.id, "REQUEST_INFO")
                              }
                              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                            >
                              {m.requestInfoButton}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                void handleReview(item.id, "REJECT")
                              }
                              className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                            >
                              {m.rejectButton}
                            </button>
                          </>
                        )}
                        {item.verificationStatus === "VERIFIED" && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                void handleStatusUpdate(item.id, "SUSPEND")
                              }
                              className="rounded-lg border border-amber-300 px-2.5 py-1 text-xs font-medium text-amber-800"
                            >
                              {m.suspendButton}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() =>
                                void handleStatusUpdate(item.id, "REVOKE")
                              }
                              className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700"
                            >
                              {m.revokeButton}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleLoadHistory(item.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                        >
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>{m.historyButton}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {historyRelId && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {pm.guardians.timelineTitle} ({historyRelId.slice(0, 8)}…)
          </h2>
          <ol className="mt-3 space-y-2 text-xs">
            {history.map((ev) => (
              <li
                key={ev.id}
                className="rounded-xl bg-slate-50 px-3.5 py-2.5 dark:bg-slate-800/60"
              >
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {ev.toStatus
                      ? (pm.labels.guardianStatuses[ev.toStatus] ?? ev.toStatus)
                      : ev.eventType}
                  </span>
                  <span className="text-slate-500">
                    {new Date(ev.occurredAt).toLocaleString()}
                  </span>
                </div>
                {ev.reason && (
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    {ev.reason}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

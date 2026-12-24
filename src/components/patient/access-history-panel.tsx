"use client";

import Link from "next/link";
import { FileClock, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchMyPatientProfile, isAbortError } from "@/lib/api/patient-client";
import {
  fetchPatientAccessHistoryApi,
  type PatientAccessEventDto,
} from "@/lib/api/patient-portal-client";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import {
  EmptyStateCard,
  ErrorBanner,
  PageSkeleton,
  usePatientShell,
} from "./patient-shell";

const PAGE_SIZE = 15;

function formatActionLabel(raw: string): string {
  return raw
    .toLowerCase()
    .split("_")
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

export function AccessHistoryPanel() {
  const { locale, messages, formatApiError } = usePatientShell();
  const pm = getPatientPortalMessages(locale);
  const m = pm.accessHistory;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [events, setEvents] = useState<readonly PatientAccessEventDto[]>([]);
  const [offset, setOffset] = useState(0);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = useCallback(
    async (nextOffset: number, signal?: AbortSignal, showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setError(null);
      }
      try {
        const me = await fetchMyPatientProfile(signal);
        if (!me) {
          setPatientId(null);
          setEvents([]);
          setError(null);
          return;
        }
        const id = me.profile.id;
        setPatientId(id);
        const list = await fetchPatientAccessHistoryApi(
          id,
          { limit: PAGE_SIZE, offset: nextOffset },
          signal,
        );
        setEvents(list);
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
        void load(offset, controller.signal, false);
      }
    });
    return () => controller.abort();
  }, [load, offset]);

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

  const filtered = events.filter((ev) => {
    const ts = new Date(ev.occurredAt).getTime();
    if (fromDate) {
      const fromMs = new Date(`${fromDate}T00:00:00Z`).getTime();
      if (ts < fromMs) return false;
    }
    if (toDate) {
      const toMs = new Date(`${toDate}T23:59:59.999Z`).getTime();
      if (ts > toMs) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/15 text-[#0D9488]">
          <FileClock className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ms-ink)]">
            {m.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--ms-muted)]">{m.subtitle}</p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface-subtle)] p-4 text-xs text-[var(--ms-muted)]">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]"
          aria-hidden="true"
        />
        <p>{m.privacyNotice}</p>
      </div>

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => void load(offset, undefined, true)}
          retryLabel={messages.common.retry}
        />
      )}

      {/* Date filter */}
      <div className="grid gap-3 rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)] p-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="history-from-date"
            className="block text-xs font-medium text-[var(--ms-muted)]"
          >
            {m.fromDateLabel}
          </label>
          <input
            id="history-from-date"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label
            htmlFor="history-to-date"
            className="block text-xs font-medium text-[var(--ms-muted)]"
          >
            {m.toDateLabel}
          </label>
          <input
            id="history-to-date"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[var(--ms-border)] bg-[var(--ms-bg)] px-3 py-2 text-sm"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyStateCard title={m.emptyTitle} body={m.emptyBody} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--ms-border)] bg-[var(--ms-surface)]">
          <table className="min-w-full divide-y divide-[var(--ms-border)] text-left text-sm">
            <thead className="bg-[var(--ms-surface-subtle)] text-xs uppercase text-[var(--ms-muted)]">
              <tr>
                <th scope="col" className="px-4 py-3">
                  {m.colTime}
                </th>
                <th scope="col" className="px-4 py-3">
                  {m.colAction}
                </th>
                <th scope="col" className="px-4 py-3">
                  {m.colOutcome}
                </th>
                <th scope="col" className="px-4 py-3">
                  {m.colActor}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ms-border)]">
              {filtered.map((ev) => (
                <tr key={ev.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--ms-muted)]">
                    {new Date(ev.occurredAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium text-[var(--ms-ink)]">
                    {formatActionLabel(ev.action)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        ev.outcome === "ALLOWED"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                          : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                      }`}
                    >
                      {pm.labels.auditOutcomes[ev.outcome] ?? ev.outcome}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--ms-muted)]">
                    {ev.actorUserId.slice(0, 8)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
          className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface)] px-4 py-2 text-xs font-semibold text-[var(--ms-ink)] disabled:opacity-45"
        >
          {m.prevPage}
        </button>
        <button
          type="button"
          disabled={events.length < PAGE_SIZE}
          onClick={() => setOffset((o) => o + PAGE_SIZE)}
          className="rounded-xl border border-[var(--ms-border)] bg-[var(--ms-surface)] px-4 py-2 text-xs font-semibold text-[var(--ms-ink)] disabled:opacity-45"
        >
          {m.nextPage}
        </button>
      </div>
    </div>
  );
}

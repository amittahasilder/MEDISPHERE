"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";

export interface SessionListItem {
  readonly id: string;
  readonly isCurrent: boolean;
  readonly ipAddress: string;
  readonly userAgent: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly mfaVerified: boolean;
}

interface SessionsPanelProps {
  readonly locale: UiLocale;
  readonly initialSessions: readonly SessionListItem[];
}

export function SessionsPanel({
  locale,
  initialSessions,
}: SessionsPanelProps) {
  const router = useRouter();
  const dict = getAuthDictionary(locale);

  const [sessions, setSessions] = useState<readonly SessionListItem[]>(
    initialSessions,
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revokeSession(sessionId: string): Promise<void> {
    setError(null);
    setMessage(null);
    setBusyId(sessionId);

    try {
      const res = await fetch(`/api/account/sessions/${sessionId}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        revokedCurrentSession?: boolean;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Unable to revoke session.");
        return;
      }

      if (data.revokedCurrentSession) {
        router.push("/login");
        router.refresh();
        return;
      }

      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
      setMessage("Session revoked immediately.");
      router.refresh();
    } catch {
      setError("Network error while revoking session.");
    } finally {
      setBusyId(null);
    }
  }

  async function revokeOtherDevices(): Promise<void> {
    setError(null);
    setMessage(null);
    setBusyId("others");

    try {
      const res = await fetch("/api/account/sessions/revoke-others", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        revokedCount?: number;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Unable to sign out other devices.");
        return;
      }
      setSessions((prev) => prev.filter((item) => item.isCurrent));
      setMessage(
        `Signed out ${data.revokedCount ?? 0} other session(s) immediately.`,
      );
      router.refresh();
    } catch {
      setError("Network error while signing out other devices.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {dict.sessionsTitle}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Database-backed sessions validated on every request with zero stale cache window.
          </p>
        </div>

        <button
          type="button"
          onClick={revokeOtherDevices}
          disabled={busyId !== null || sessions.length <= 1}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          {busyId === "others" ? dict.loading : "Sign Out Other Devices"}
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {error}
        </div>
      ) : null}
      {message ? (
        <div
          role="status"
          className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
        >
          {message}
        </div>
      ) : null}

      <ul className="mt-5 space-y-3">
        {sessions.map((session) => (
          <li
            key={session.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4 text-xs"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-900">
                  {session.userAgent}
                </span>
                {session.isCurrent ? (
                  <StatusBadge label="Current Device" tone="ok" />
                ) : null}
                {session.mfaVerified ? (
                  <StatusBadge label="MFA Verified" tone="neutral" />
                ) : null}
              </div>
              <p className="text-slate-500">
                Created: {new Date(session.createdAt).toLocaleString()} ·
                Expires: {new Date(session.expiresAt).toLocaleString()}
              </p>
            </div>

            <button
              type="button"
              onClick={() => revokeSession(session.id)}
              disabled={busyId !== null}
              className="rounded-md border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50"
            >
              {busyId === session.id ? dict.loading : "Revoke"}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

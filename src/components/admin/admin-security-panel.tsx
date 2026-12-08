"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface RoleAssignmentItem {
  readonly id: string;
  readonly role: string;
  readonly userId: string;
  readonly userName: string;
  readonly userEmail: string;
  readonly mfaEnforced: boolean;
}

export interface AuditEventRow {
  readonly id: string;
  readonly category: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly occurredAt: string;
}

export function AdminSecurityPanel({
  locale,
  canManageRoles,
  actorUserId,
  assignments,
  auditEvents,
}: {
  readonly locale: UiLocale;
  readonly canManageRoles: boolean;
  readonly actorUserId: string;
  readonly assignments: readonly RoleAssignmentItem[];
  readonly auditEvents: readonly AuditEventRow[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [targetUserId, setTargetUserId] = useState("");
  const [role, setRole] = useState("COMPLIANCE_ADMIN");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function onGrantRole(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId, role, reason }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Role assignment failed.");
        return;
      }
      setTargetUserId("");
      setReason("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function revokeRole(assignmentId: string): Promise<void> {
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/roles/${assignmentId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Platform role review revocation" }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Role revocation failed.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {copy.adminSecurityTitle}
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Least-privilege platform administration with enforced MFA and self-escalation prevention.
        </p>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        ) : null}

        {canManageRoles ? (
          <form
            onSubmit={onGrantRole}
            className="mt-4 grid gap-3 sm:grid-cols-3"
          >
            <label className="text-xs font-medium text-slate-700">
              Target User UUID
              <input
                required
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Platform Role
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="COMPLIANCE_ADMIN">COMPLIANCE_ADMIN</option>
                <option value="FINANCE_ADMIN">FINANCE_ADMIN</option>
                <option value="SUPPORT_AGENT">SUPPORT_AGENT</option>
                <option value="CONTENT_MODERATOR">CONTENT_MODERATOR</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Authorization Reason
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
              >
                Assign Platform Role
              </button>
            </div>
          </form>
        ) : null}

        <div className="mt-5 overflow-x-auto">
          {assignments.length === 0 ? (
            <p className="text-sm text-slate-500">{copy.emptyList}</p>
          ) : (
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Administrator
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Role
                  </th>
                  <th scope="col" className="px-3 py-2">
                    MFA Policy
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {assignments.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-900">{a.userName}</p>
                      <p className="text-xs text-slate-500">{a.userEmail}</p>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-teal-800">
                      {a.role}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {a.mfaEnforced ? "ENFORCED" : "STANDARD"}
                    </td>
                    <td className="px-3 py-2">
                      {canManageRoles && a.userId !== actorUserId ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => revokeRole(a.id)}
                          className="rounded border border-rose-300 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                        >
                          Revoke
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          Immutable Audit Events (Latest 40)
        </h2>
        {auditEvents.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Occurred (UTC)
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Category
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Target
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {ev.occurredAt}
                    </td>
                    <td className="px-3 py-2">{ev.category}</td>
                    <td className="px-3 py-2 font-mono text-teal-800">
                      {ev.action}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {ev.targetType}:{ev.targetId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

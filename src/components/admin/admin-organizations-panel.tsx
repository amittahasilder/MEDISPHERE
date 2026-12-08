"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface AdminOnboardingAppRow {
  readonly id: string;
  readonly organizationName: string;
  readonly organizationType: string;
  readonly registrationNumber: string | null;
  readonly licensingAuthority: string | null;
  readonly status: string;
  readonly applicantEmail: string;
}

export interface AdminOrganizationRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly type: string;
  readonly status: string;
  readonly branchCount: number;
  readonly memberCount: number;
}

export function AdminOrganizationsPanel({
  locale,
  applications,
  organizations,
}: {
  readonly locale: UiLocale;
  readonly applications: readonly AdminOnboardingAppRow[];
  readonly organizations: readonly AdminOrganizationRow[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function reviewApp(
    requestId: string,
    action: "APPROVE" | "REQUEST_INFO" | "REJECT",
  ): Promise<void> {
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusyId(requestId);
    try {
      const res = await fetch(`/api/admin/organizations/${requestId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...(action === "REQUEST_INFO"
            ? { notes: noteInput || "Provide additional licensing proof." }
            : {}),
          ...(action === "REJECT"
            ? { reason: noteInput || "Compliance verification not satisfied." }
            : {}),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Compliance review failed.");
        return;
      }
      setNoteInput("");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function mutateOrgStatus(
    orgId: string,
    action: "SUSPEND" | "REACTIVATE",
  ): Promise<void> {
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusyId(orgId);
    try {
      const res = await fetch(`/api/admin/organizations/${orgId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reason: noteInput || `Compliance status change: ${action}`,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Lifecycle update failed.");
        return;
      }
      setNoteInput("");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {copy.adminOrgsTitle}
        </h1>
        <p className="mt-1 text-xs text-slate-500">
          Compliance verification creates active multi-tenant workspaces atomically. Self-approval is prohibited.
        </p>

        <div className="mt-4">
          <label className="block text-xs font-medium text-slate-700">
            Review Notes / Reason (for Request Info, Rejection, or Suspension)
            <input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Enter compliance reason or additional information request"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="mt-4 overflow-x-auto">
          {applications.length === 0 ? (
            <p className="text-sm text-slate-500">{copy.emptyList}</p>
          ) : (
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Applicant Organization
                  </th>
                  <th scope="col" className="px-3 py-2">
                    License
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Decision
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {applications.map((app) => (
                  <tr key={app.id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-900">
                        {app.organizationName} ({app.organizationType})
                      </p>
                      <p className="text-xs text-slate-500">
                        {app.applicantEmail}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-700">
                      {app.licensingAuthority ?? "—"} ·{" "}
                      {app.registrationNumber ?? "—"}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-teal-800">
                      {app.status}
                    </td>
                    <td className="px-3 py-2">
                      {app.status === "PENDING_VERIFICATION" ||
                      app.status === "INFO_REQUESTED" ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => reviewApp(app.id, "APPROVE")}
                            className="rounded bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => reviewApp(app.id, "REQUEST_INFO")}
                            className="rounded border border-amber-300 px-2.5 py-1 text-xs text-amber-800 hover:bg-amber-50"
                          >
                            Request Info
                          </button>
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() => reviewApp(app.id, "REJECT")}
                            className="rounded border border-rose-300 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50"
                          >
                            Reject
                          </button>
                        </div>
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
          Registered Organizations
        </h2>
        {organizations.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Organization
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Scale
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Lifecycle
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {organizations.map((org) => (
                  <tr key={org.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {org.name} (/{org.slug})
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {org.branchCount} branches · {org.memberCount} members
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-teal-800">
                      {org.status}
                    </td>
                    <td className="px-3 py-2">
                      {org.status === "ACTIVE" ? (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => mutateOrgStatus(org.id, "SUSPEND")}
                          className="rounded border border-rose-300 px-2.5 py-1 text-xs text-rose-700 hover:bg-rose-50"
                        >
                          Suspend
                        </button>
                      ) : org.status === "SUSPENDED" ? (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => mutateOrgStatus(org.id, "REACTIVATE")}
                          className="rounded border border-teal-300 px-2.5 py-1 text-xs text-teal-800 hover:bg-teal-50"
                        >
                          Reactivate
                        </button>
                      ) : (
                        "—"
                      )}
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

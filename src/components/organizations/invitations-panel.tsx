"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface SentInvitationItem {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly status: string;
  readonly expiresAt: string;
  readonly assignedBranch: {
    readonly code: string;
    readonly name: string;
  } | null;
}

export function OrganizationInvitationsPanel({
  locale,
  initialToken,
  canManageOrgInvites,
  organizationName,
  sentInvitations,
  branches,
}: {
  readonly locale: UiLocale;
  readonly initialToken: string;
  readonly canManageOrgInvites: boolean;
  readonly organizationName: string | null;
  readonly sentInvitations: readonly SentInvitationItem[];
  readonly branches: readonly { readonly id: string; readonly code: string; readonly name: string }[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [token, setToken] = useState(initialToken);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("DOCTOR_MEMBER");
  const [branchId, setBranchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function onSendInvite(e: FormEvent): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/organization/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail,
          role: inviteRole,
          assignedBranchId: branchId || null,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Failed to send invitation.");
        return;
      }
      setStatusMsg(`Invitation dispatched to ${inviteEmail}.`);
      setInviteEmail("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onAcceptToken(e: FormEvent): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/organization/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Unable to accept invitation.");
        return;
      }
      setStatusMsg(
        "Invitation accepted! Switch into the organization on /account/workspaces.",
      );
      setToken("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function mutateInvite(
    invitationId: string,
    action: "revoke" | "resend",
  ): Promise<void> {
    if (action === "revoke" && !window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch(
        `/api/organization/invitations/${invitationId}/${action}`,
        { method: "POST" },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? `Failed to ${action} invitation.`);
        return;
      }
      setStatusMsg(`Invitation ${action} completed.`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {copy.invitationsTitle}
        </h1>
        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        ) : null}
        {statusMsg ? (
          <div
            role="status"
            className="mt-4 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-800"
          >
            {statusMsg}
          </div>
        ) : null}

        <form onSubmit={onAcceptToken} className="mt-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-800">
            Accept Received Single-Use Invitation Token
          </h2>
          <div className="flex flex-wrap gap-2">
            <input
              required
              placeholder="Paste single-use invitation token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="min-w-[260px] flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {busy ? copy.loadingText : "Accept Invitation"}
            </button>
          </div>
        </form>
      </section>

      {canManageOrgInvites && organizationName ? (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              Invite Staff to {organizationName}
            </h2>
            <form
              onSubmit={onSendInvite}
              className="mt-4 grid gap-3 sm:grid-cols-3"
            >
              <label className="text-xs font-medium text-slate-700">
                Staff Email
                <input
                  required
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Organization Role
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="ORG_ADMIN">ORG_ADMIN</option>
                  <option value="CLINIC_MANAGER">CLINIC_MANAGER</option>
                  <option value="DOCTOR_MEMBER">DOCTOR_MEMBER</option>
                  <option value="NURSE_STAFF">NURSE_STAFF</option>
                  <option value="RECEPTIONIST">RECEPTIONIST</option>
                  <option value="BILLING_STAFF">BILLING_STAFF</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700">
                Optional Branch Restriction
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
                >
                  Send Staff Invitation
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              Organization Invitation Log
            </h2>
            {sentInvitations.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th scope="col" className="px-3 py-2">
                        Email
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Role
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Branch
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Status
                      </th>
                      <th scope="col" className="px-3 py-2">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sentInvitations.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-3 py-2 text-slate-900">{inv.email}</td>
                        <td className="px-3 py-2 font-mono text-xs text-teal-800">
                          {inv.role}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600">
                          {inv.assignedBranch ? inv.assignedBranch.code : "All"}
                        </td>
                        <td className="px-3 py-2 text-xs">{inv.status}</td>
                        <td className="px-3 py-2">
                          {inv.status === "PENDING" ? (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => mutateInvite(inv.id, "resend")}
                                className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100"
                              >
                                Resend
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => mutateInvite(inv.id, "revoke")}
                                className="rounded border border-rose-300 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                              >
                                Revoke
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
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

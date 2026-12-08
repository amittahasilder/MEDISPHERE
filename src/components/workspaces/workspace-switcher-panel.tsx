"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface WorkspaceBranchItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isPrimary: boolean;
  readonly isActive: boolean;
}

export interface WorkspaceOrganizationItem {
  readonly organizationId: string;
  readonly slug: string;
  readonly name: string;
  readonly type: string;
  readonly role: string;
  readonly assignedBranchId: string | null;
  readonly isActiveWorkspace: boolean;
  readonly branches: readonly WorkspaceBranchItem[];
}

export interface PendingInviteItem {
  readonly id: string;
  readonly email: string;
  readonly role: string;
  readonly expiresAt: string;
  readonly organization: {
    readonly id: string;
    readonly name: string;
    readonly type: string;
  };
  readonly assignedBranch: {
    readonly code: string;
    readonly name: string;
  } | null;
}

interface WorkspaceSwitcherPanelProps {
  readonly locale: UiLocale;
  readonly activeOrganizationId: string | null;
  readonly activeBranchId: string | null;
  readonly organizations: readonly WorkspaceOrganizationItem[];
  readonly pendingInvitations: readonly PendingInviteItem[];
}

export function WorkspaceSwitcherPanel({
  locale,
  activeOrganizationId,
  activeBranchId,
  organizations,
  pendingInvitations,
}: WorkspaceSwitcherPanelProps) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [branchSelections, setBranchSelections] = useState<
    Record<string, string>
  >({});

  async function handleSwitch(
    organizationId: string | null,
    branchId?: string | null,
  ): Promise<void> {
    setErrorMsg(null);
    setBusyId(organizationId ?? "PERSONAL");
    try {
      const res = await fetch("/api/account/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId,
          ...(branchId !== undefined ? { branchId } : {}),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Failed to switch workspace.");
        return;
      }
      router.refresh();
    } catch {
      setErrorMsg("Network error while switching workspace.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectInvite(invitationId: string): Promise<void> {
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusyId(invitationId);
    try {
      const res = await fetch("/api/organization/invitations/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId }),
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: { message?: string } };
        setErrorMsg(json.error?.message ?? "Unable to reject invitation.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {copy.workspacesTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{copy.workspacesSubtitle}</p>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div>
            <p className="text-sm font-medium text-slate-900">
              {copy.personalWorkspaceLabel}
            </p>
            <p className="text-xs text-slate-500">
              {activeOrganizationId === null ? copy.activeBadge : "Standby"}
            </p>
          </div>
          {activeOrganizationId !== null ? (
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => handleSwitch(null)}
              className="rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-50"
            >
              {busyId === "PERSONAL" ? copy.loadingText : copy.switchToPersonal}
            </button>
          ) : (
            <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-medium text-teal-800">
              {copy.activeBadge}
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-3 text-xs">
          <Link
            href="/organization/onboarding"
            className="rounded-md border border-teal-300 bg-teal-50 px-3 py-1.5 font-medium text-teal-800 hover:bg-teal-100"
          >
            {copy.onboardingTitle}
          </Link>
          {activeOrganizationId ? (
            <>
              <Link
                href="/organization/settings"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                {copy.settingsTitle}
              </Link>
              <Link
                href="/organization/branches"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                {copy.branchesTitle}
              </Link>
              <Link
                href="/organization/members"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                {copy.membersTitle}
              </Link>
              <Link
                href="/organization/invitations"
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                {copy.invitationsTitle}
              </Link>
            </>
          ) : null}
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          Authorized Organizations
        </h2>
        {organizations.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Organization
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Type
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Role
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Branch Context
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {organizations.map((org) => {
                  const chosenBranch =
                    branchSelections[org.organizationId] ??
                    org.assignedBranchId ??
                    (org.isActiveWorkspace ? activeBranchId ?? "" : "");

                  return (
                    <tr key={org.organizationId}>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {org.name}
                        <span className="block text-xs text-slate-500">
                          /{org.slug}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-700">{org.type}</td>
                      <td className="px-3 py-2 font-mono text-xs text-teal-800">
                        {org.role}
                      </td>
                      <td className="px-3 py-2">
                        {org.branches.length > 0 ? (
                          <select
                            aria-label={`Select branch for ${org.name}`}
                            disabled={org.assignedBranchId !== null}
                            value={chosenBranch}
                            onChange={(e) =>
                              setBranchSelections((prev) => ({
                                ...prev,
                                [org.organizationId]: e.target.value,
                              }))
                            }
                            className="rounded border border-slate-300 px-2 py-1 text-xs"
                          >
                            {org.assignedBranchId === null ? (
                              <option value="">All Branches</option>
                            ) : null}
                            {org.branches.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.code} — {b.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() =>
                            handleSwitch(
                              org.organizationId,
                              chosenBranch || null,
                            )
                          }
                          className="rounded-md bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                        >
                          {busyId === org.organizationId
                            ? copy.loadingText
                            : org.isActiveWorkspace
                              ? "Update Branch"
                              : copy.switchToOrg}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pendingInvitations.length > 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">
            Pending Staff Invitations for Your Verified Email
          </h2>
          <div className="mt-3 space-y-3">
            {pendingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"
              >
                <div>
                  <p className="font-medium text-slate-900">
                    {inv.organization.name} ({inv.role})
                  </p>
                  <p className="text-xs text-slate-500">
                    {inv.assignedBranch
                      ? `Branch: ${inv.assignedBranch.name} · `
                      : ""}
                    Open your emailed single-use link to accept on /organization/invitations.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => handleRejectInvite(inv.id)}
                  className="rounded border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  Decline
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface MemberListItem {
  readonly id: string;
  readonly role: string;
  readonly status: string;
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
  };
  readonly assignedBranch: {
    readonly code: string;
    readonly name: string;
  } | null;
}

const ASSIGNABLE_ROLES = [
  "ORG_ADMIN",
  "CLINIC_MANAGER",
  "DOCTOR_MEMBER",
  "NURSE_STAFF",
  "RECEPTIONIST",
  "BILLING_STAFF",
] as const;

export function OrganizationMembersPanel({
  locale,
  organizationName,
  actorUserId,
  actorRole,
  canManage,
  members,
}: {
  readonly locale: UiLocale;
  readonly organizationName: string;
  readonly actorUserId: string;
  readonly actorRole: string;
  readonly canManage: boolean;
  readonly members: readonly MemberListItem[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function updateMember(
    memberId: string,
    payload: { role?: string; status?: string },
  ): Promise<void> {
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusyId(memberId);
    try {
      const res = await fetch(`/api/organization/members/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Member update denied.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function transferOwnership(targetMemberId: string): Promise<void> {
    if (
      !window.confirm(
        "Transfer organization ownership? Your account will be demoted to ORG_ADMIN and MFA + recent sign-in is required.",
      )
    ) {
      return;
    }
    setErrorMsg(null);
    setBusyId(targetMemberId);
    try {
      const res = await fetch(
        "/api/organization/members/transfer-ownership",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetMemberId }),
        },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Ownership transfer failed.");
        return;
      }
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-xl font-semibold text-slate-900">
        {copy.membersTitle}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        {organizationName} · Your Role:{" "}
        <span className="font-mono text-teal-800">{actorRole}</span>
      </p>

      {errorMsg ? (
        <div
          role="alert"
          className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
        >
          {errorMsg}
        </div>
      ) : null}

      {members.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">{copy.emptyList}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Staff Member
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
                  Controls
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {members.map((m) => {
                const isSelf = m.user.id === actorUserId;
                const isOwner = m.role === "ORG_OWNER";
                return (
                  <tr key={m.id}>
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-900">
                        {m.user.name}
                      </p>
                      <p className="text-xs text-slate-500">{m.user.email}</p>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-teal-800">
                      {m.role}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {m.assignedBranch
                        ? `${m.assignedBranch.code} (${m.assignedBranch.name})`
                        : "All Branches"}
                    </td>
                    <td className="px-3 py-2 text-xs">{m.status}</td>
                    <td className="px-3 py-2">
                      {canManage && !isSelf && !isOwner ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Change role for ${m.user.email}`}
                            disabled={busyId !== null}
                            defaultValue={m.role}
                            onChange={(e) =>
                              updateMember(m.id, { role: e.target.value })
                            }
                            className="rounded border border-slate-300 px-2 py-1 text-xs"
                          >
                            {ASSIGNABLE_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          {m.status === "ACTIVE" ? (
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() =>
                                updateMember(m.id, { status: "SUSPENDED" })
                              }
                              className="rounded border border-amber-300 px-2 py-1 text-xs text-amber-800 hover:bg-amber-50"
                            >
                              Suspend
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() =>
                                updateMember(m.id, { status: "ACTIVE" })
                              }
                              className="rounded border border-teal-300 px-2 py-1 text-xs text-teal-800 hover:bg-teal-50"
                            >
                              Reactivate
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId !== null}
                            onClick={() =>
                              updateMember(m.id, { status: "REMOVED" })
                            }
                            className="rounded border border-rose-300 px-2 py-1 text-xs text-rose-700 hover:bg-rose-50"
                          >
                            Remove
                          </button>
                          {actorRole === "ORG_OWNER" &&
                          m.status === "ACTIVE" ? (
                            <button
                              type="button"
                              disabled={busyId !== null}
                              onClick={() => transferOwnership(m.id)}
                              className="rounded bg-slate-800 px-2 py-1 text-xs text-white hover:bg-slate-900"
                            >
                              Make Owner
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {isSelf ? "Current user" : "Protected owner"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

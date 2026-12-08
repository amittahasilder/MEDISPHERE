"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface BranchListItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly address: string | null;
  readonly phone: string | null;
  readonly isPrimary: boolean;
  readonly isActive: boolean;
}

export function OrganizationBranchesPanel({
  locale,
  organizationName,
  canManage,
  branches,
}: {
  readonly locale: UiLocale;
  readonly organizationName: string;
  readonly canManage: boolean;
  readonly branches: readonly BranchListItem[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function onCreate(e: FormEvent): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch("/api/organization/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, name, address, phone }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Failed to create branch.");
        return;
      }
      setCode("");
      setName("");
      setAddress("");
      setPhone("");
      router.refresh();
    } catch {
      setErrorMsg("Network error creating branch.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleBranch(branch: BranchListItem): Promise<void> {
    if (!window.confirm(copy.confirmActionPrompt)) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/organization/branches/${branch.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !branch.isActive }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Failed to update branch.");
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
          {copy.branchesTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{organizationName}</p>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        ) : null}

        {canManage ? (
          <form onSubmit={onCreate} className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-700">
              Branch Code (e.g. DHK_NORTH)
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Branch Name
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Address
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Phone
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {busy ? copy.loadingText : "Create Branch"}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          Configured Branches
        </h2>
        {branches.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Code
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {branches.map((branch) => (
                  <tr key={branch.id}>
                    <td className="px-3 py-2 font-mono text-xs text-slate-900">
                      {branch.code}
                    </td>
                    <td className="px-3 py-2 text-slate-800">
                      {branch.name}{" "}
                      {branch.isPrimary ? (
                        <span className="ml-1 rounded bg-teal-100 px-1.5 py-0.5 text-xs text-teal-800">
                          Primary
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {branch.isActive ? "ACTIVE" : "INACTIVE"}
                    </td>
                    <td className="px-3 py-2">
                      {canManage && !branch.isPrimary ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleBranch(branch)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-100"
                        >
                          {branch.isActive ? "Deactivate" : "Activate"}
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

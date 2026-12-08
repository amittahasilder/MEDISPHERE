"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface OrganizationSettingRow {
  readonly id: string;
  readonly settingKey: string;
  readonly settingValue: unknown;
  readonly updatedAt: string;
}

export function OrganizationSettingsPanel({
  locale,
  organizationName,
  organizationType,
  organizationSlug,
  role,
  activeMembers,
  activeBranches,
  maxStaffSeats,
  maxBranches,
  canEdit,
  settings,
}: {
  readonly locale: UiLocale;
  readonly organizationName: string;
  readonly organizationType: string;
  readonly organizationSlug: string;
  readonly role: string;
  readonly activeMembers: number;
  readonly activeBranches: number;
  readonly maxStaffSeats: number;
  readonly maxBranches: number;
  readonly canEdit: boolean;
  readonly settings: readonly OrganizationSettingRow[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [settingKey, setSettingKey] = useState("scheduling.timezone");
  const [settingJson, setSettingJson] = useState('{"timezone": "Asia/Dhaka"}');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    let parsedJson: Record<string, unknown>;
    try {
      parsedJson = JSON.parse(settingJson) as Record<string, unknown>;
    } catch {
      setErrorMsg("Setting value must be a valid JSON object.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/organization/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settingKey, settingValue: parsedJson }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Failed to update setting.");
        return;
      }
      setStatusMsg(`Saved setting "${settingKey}".`);
      router.refresh();
    } catch {
      setErrorMsg("Network error saving setting.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {copy.settingsTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {organizationName} ({organizationType}) · /{organizationSlug} · Role:{" "}
          <span className="font-mono text-teal-800">{role}</span>
        </p>

        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <span className="text-xs text-slate-500">Staff Seat Usage</span>
            <p className="font-semibold text-slate-900">
              {activeMembers} / {maxStaffSeats}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <span className="text-xs text-slate-500">Branch Usage</span>
            <p className="font-semibold text-slate-900">
              {activeBranches} / {maxBranches}
            </p>
          </div>
        </div>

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

        {canEdit ? (
          <form onSubmit={onSubmit} className="mt-5 space-y-3">
            <label className="block text-xs font-medium text-slate-700">
              Setting Key
              <input
                required
                value={settingKey}
                onChange={(e) => setSettingKey(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700">
              Setting Value (JSON)
              <textarea
                required
                rows={3}
                value={settingJson}
                onChange={(e) => setSettingJson(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? copy.loadingText : copy.submitButton}
            </button>
          </form>
        ) : null}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          Persisted Tenant Settings
        </h2>
        {settings.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Key
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {settings.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-mono text-xs text-slate-900">
                      {s.settingKey}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-600">
                      {JSON.stringify(s.settingValue)}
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

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";

export interface AccountProfileSnapshot {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly twoFactorEnabled: boolean;
  readonly accountStatus: string;
  readonly platformRole: string;
  readonly preferredLocale: "EN_BD" | "BN_BD";
  readonly registrationIntent: string;
  readonly phoneNumber: string | null;
  readonly doctorApplication: {
    readonly verificationStatus: string;
    readonly bmdcRegistrationNumber: string | null;
    readonly specialty: string | null;
  } | null;
  readonly organizationRequests: readonly {
    readonly id: string;
    readonly organizationName: string;
    readonly organizationType: string;
    readonly status: string;
  }[];
}

interface AccountProfilePanelProps {
  readonly locale: UiLocale;
  readonly profile: AccountProfileSnapshot;
}

export function AccountProfilePanel({
  locale,
  profile,
}: AccountProfilePanelProps) {
  const router = useRouter();
  const dict = getAuthDictionary(locale);

  const [name, setName] = useState(profile.name);
  const [preferredLocale, setPreferredLocale] = useState<"EN_BD" | "BN_BD">(
    profile.preferredLocale,
  );
  const [phoneNumber, setPhoneNumber] = useState(profile.phoneNumber ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);

    try {
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          preferredLocale,
          phoneNumber: phoneNumber.trim() ? phoneNumber.trim() : null,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(data.error?.message ?? "Unable to update profile.");
        return;
      }

      setMessage("Account profile updated.");
      router.refresh();
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">
              {dict.accountTitle}
            </h1>
            <p className="mt-1 text-sm text-slate-600">{profile.email}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge
              label={profile.emailVerified ? "Email Verified" : "Unverified"}
              tone={profile.emailVerified ? "ok" : "warning"}
            />
            <StatusBadge
              label={profile.twoFactorEnabled ? "MFA Active" : "MFA Not Enabled"}
              tone={profile.twoFactorEnabled ? "ok" : "warning"}
            />
            <StatusBadge label={`Status: ${profile.accountStatus}`} tone="neutral" />
          </div>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          {error ? (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {error}
            </div>
          ) : null}
          {message ? (
            <div
              role="status"
              className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
            >
              {message}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="acct-name"
                className="block text-sm font-medium text-slate-800"
              >
                {dict.fullNameLabel}
              </label>
              <input
                id="acct-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={saving}
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="acct-locale"
                className="block text-sm font-medium text-slate-800"
              >
                Preferred Language
              </label>
              <select
                id="acct-locale"
                value={preferredLocale}
                onChange={(e) =>
                  setPreferredLocale(e.target.value as "EN_BD" | "BN_BD")
                }
                disabled={saving}
                className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
              >
                <option value="EN_BD">English (Bangladesh)</option>
                <option value="BN_BD">বাংলা (Bangladesh)</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="acct-phone"
              className="block text-sm font-medium text-slate-800"
            >
              Contact Phone (optional, SMS OTP not enabled yet)
            </label>
            <input
              id="acct-phone"
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="+8801XXXXXXXXX"
              disabled={saving}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {saving ? dict.loading : "Save Changes"}
          </button>
        </form>
      </div>

      {profile.doctorApplication ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          <h2 className="font-semibold">Doctor Credential Application</h2>
          <p className="mt-1 text-xs">
            Verification Status:{" "}
            <strong className="font-mono">
              {profile.doctorApplication.verificationStatus}
            </strong>
            {profile.doctorApplication.bmdcRegistrationNumber
              ? ` · BMDC: ${profile.doctorApplication.bmdcRegistrationNumber}`
              : ""}
            {profile.doctorApplication.specialty
              ? ` · Specialty: ${profile.doctorApplication.specialty}`
              : ""}
          </p>
          <p className="mt-1 text-xs text-amber-900">
            Clinical privileges remain disabled until compliance verification and MFA are completed.
          </p>
        </div>
      ) : null}

      {profile.organizationRequests.length > 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Organization Onboarding Requests
          </h2>
          <ul className="mt-3 space-y-2 text-xs text-slate-700">
            {profile.organizationRequests.map((req) => (
              <li
                key={req.id}
                className="flex items-center justify-between rounded border border-slate-200 px-3 py-2"
              >
                <span>
                  <strong>{req.organizationName}</strong> ({req.organizationType})
                </span>
                <StatusBadge label={req.status} tone="warning" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/account/security"
          className="rounded-xl border border-slate-200 bg-white p-5 transition hover:border-teal-500"
        >
          <h2 className="text-sm font-semibold text-slate-900">
            {dict.securityTitle}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Manage authenticator app MFA, recovery codes, password changes, and audit events.
          </p>
        </Link>
        <Link
          href="/account/sessions"
          className="rounded-xl border border-slate-200 bg-white p-5 transition hover:border-teal-500"
        >
          <h2 className="text-sm font-semibold text-slate-900">
            {dict.sessionsTitle}
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Inspect active database sessions, revoke individual devices, or sign out everywhere else.
          </p>
        </Link>
      </div>
    </div>
  );
}

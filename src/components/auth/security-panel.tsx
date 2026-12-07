"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { authClient } from "@/lib/auth-client";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";
import { PasswordField } from "./password-field";

export interface SecurityOverviewSnapshot {
  readonly twoFactorEnabled: boolean;
  readonly mfaEnforced: boolean;
  readonly sessionMfaVerified: boolean;
  readonly recentAuthSatisfied: boolean;
  readonly hasPasswordAccount: boolean;
  readonly recentEvents: readonly {
    readonly id: string;
    readonly eventType: string;
    readonly severity: string;
    readonly occurredAt: string;
  }[];
}

interface SecurityPanelProps {
  readonly locale: UiLocale;
  readonly snapshot: SecurityOverviewSnapshot;
}

function extractTotpSecret(uri: string): string | null {
  try {
    return new URL(uri).searchParams.get("secret");
  } catch {
    return null;
  }
}

export function SecurityPanel({ locale, snapshot }: SecurityPanelProps) {
  const router = useRouter();
  const dict = getAuthDictionary(locale);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwLoading, setPwLoading] = useState(false);
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  // MFA enrollment / management state
  const [mfaPassword, setMfaPassword] = useState("");
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [mfaMessage, setMfaMessage] = useState<string | null>(null);
  const [mfaError, setMfaError] = useState<string | null>(null);

  async function handleChangePassword(event: FormEvent): Promise<void> {
    event.preventDefault();
    setPwError(null);
    setPwMessage(null);

    if (newPassword !== confirmNewPassword) {
      setPwError("New passwords do not match.");
      return;
    }

    setPwLoading(true);
    try {
      const res = await fetch("/api/account/security/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setPwError(data.error?.message ?? "Password change failed.");
        return;
      }
      setPwMessage("Password updated and other sessions revoked.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      router.refresh();
    } catch {
      setPwError("Network error while updating password.");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleStartMfaEnrollment(event: FormEvent): Promise<void> {
    event.preventDefault();
    setMfaError(null);
    setMfaMessage(null);
    setMfaLoading(true);

    try {
      const result = await authClient.twoFactor.enable({
        password: mfaPassword,
        issuer: "MediSphere",
      });
      if (result.error || !result.data || !("totpURI" in result.data)) {
        setMfaError(
          result.error?.message ?? "Unable to begin MFA enrollment.",
        );
        return;
      }
      setTotpUri(result.data.totpURI);
      setBackupCodes(result.data.backupCodes ?? null);
      setMfaPassword("");
    } catch {
      setMfaError("Error starting MFA enrollment.");
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleConfirmTotpEnrollment(event: FormEvent): Promise<void> {
    event.preventDefault();
    setMfaError(null);
    setMfaLoading(true);

    try {
      const result = await authClient.twoFactor.verifyTotp({
        code: totpVerifyCode.trim(),
      });
      if (result.error) {
        setMfaError(
          result.error.message ?? "Invalid 6-digit authenticator code.",
        );
        return;
      }
      setTotpUri(null);
      setTotpVerifyCode("");
      setMfaMessage(
        "Authenticator MFA is now enabled. Store your recovery codes in a secure offline location.",
      );
      router.refresh();
    } catch {
      setMfaError("Error verifying authenticator code.");
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleRotateBackupCodes(event: FormEvent): Promise<void> {
    event.preventDefault();
    setMfaError(null);
    setMfaMessage(null);
    setMfaLoading(true);

    try {
      const res = await fetch("/api/account/security/mfa/backup-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: mfaPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        backupCodes?: string[];
        error?: { message?: string };
      };
      if (!res.ok) {
        setMfaError(data.error?.message ?? "Could not rotate recovery codes.");
        return;
      }
      setBackupCodes(data.backupCodes ?? []);
      setMfaPassword("");
      setMfaMessage("New recovery codes generated. Previous codes are invalidated.");
      router.refresh();
    } catch {
      setMfaError("Error rotating recovery codes.");
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleDisableMfa(event: FormEvent): Promise<void> {
    event.preventDefault();
    setMfaError(null);
    setMfaMessage(null);
    setMfaLoading(true);

    try {
      const res = await fetch("/api/account/security/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: mfaPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setMfaError(data.error?.message ?? "Could not disable MFA.");
        return;
      }
      setBackupCodes(null);
      setMfaPassword("");
      setMfaMessage("Two-factor authentication has been disabled.");
      router.refresh();
    } catch {
      setMfaError("Error disabling MFA.");
    } finally {
      setMfaLoading(false);
    }
  }

  const manualSecret = totpUri ? extractTotpSecret(totpUri) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-slate-900">
            {dict.securityTitle}
          </h1>
          <div className="flex flex-wrap gap-2">
            <StatusBadge
              label={
                snapshot.twoFactorEnabled ? "TOTP MFA Enabled" : "MFA Disabled"
              }
              tone={snapshot.twoFactorEnabled ? "ok" : "warning"}
            />
            <StatusBadge
              label={
                snapshot.recentAuthSatisfied
                  ? "Recent Auth: Fresh"
                  : "Recent Auth: Re-login Required"
              }
              tone={snapshot.recentAuthSatisfied ? "ok" : "neutral"}
            />
          </div>
        </div>

        {mfaError ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {mfaError}
          </div>
        ) : null}
        {mfaMessage ? (
          <div
            role="status"
            className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            {mfaMessage}
          </div>
        ) : null}

        {backupCodes && backupCodes.length > 0 ? (
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-semibold text-amber-950">
              Single-Use Recovery Codes (shown once — store offline securely)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs text-amber-900">
              {backupCodes.map((code) => (
                <div
                  key={code}
                  className="rounded border border-amber-200 bg-white px-2 py-1"
                >
                  {code}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {!snapshot.twoFactorEnabled && !totpUri ? (
          <form onSubmit={handleStartMfaEnrollment} className="mt-5 space-y-4">
            <p className="text-xs text-slate-600">
              Enroll an authenticator app (TOTP). MFA is mandatory before platform administrative, organization administrative, or future clinical privileges can be used.
            </p>
            <PasswordField
              id="mfa-enable-password"
              name="mfaPassword"
              label="Confirm current password to begin MFA enrollment"
              value={mfaPassword}
              onChange={setMfaPassword}
              autoComplete="current-password"
              locale={locale}
              disabled={mfaLoading}
            />
            <button
              type="submit"
              disabled={mfaLoading}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {mfaLoading ? dict.loading : "Set Up Authenticator App (TOTP)"}
            </button>
          </form>
        ) : null}

        {totpUri ? (
          <form
            onSubmit={handleConfirmTotpEnrollment}
            className="mt-5 space-y-4 rounded-md border border-slate-200 bg-slate-50 p-4"
          >
            <p className="text-xs font-medium text-slate-800">
              Add this manual setup key or otpauth URI to your authenticator app, then enter the generated 6-digit code to activate MFA:
            </p>
            {manualSecret ? (
              <div className="rounded border border-slate-200 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">Manual Setup Key</p>
                <p className="mt-0.5 break-all font-mono text-xs text-slate-900">
                  {manualSecret}
                </p>
              </div>
            ) : null}
            <div>
              <label
                htmlFor="totp-confirm-code"
                className="block text-xs font-medium text-slate-800"
              >
                6-digit verification code
              </label>
              <input
                id="totp-confirm-code"
                type="text"
                inputMode="numeric"
                value={totpVerifyCode}
                onChange={(e) => setTotpVerifyCode(e.target.value)}
                required
                disabled={mfaLoading}
                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest"
              />
            </div>
            <button
              type="submit"
              disabled={mfaLoading}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {mfaLoading ? dict.loading : "Verify & Enable MFA"}
            </button>
          </form>
        ) : null}

        {snapshot.twoFactorEnabled ? (
          <div className="mt-5 space-y-4 border-t border-slate-200 pt-4">
            <PasswordField
              id="mfa-manage-password"
              name="mfaManagePassword"
              label="Current password (required for recovery code rotation or disabling MFA)"
              value={mfaPassword}
              onChange={setMfaPassword}
              autoComplete="current-password"
              locale={locale}
              disabled={mfaLoading}
            />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleRotateBackupCodes}
                disabled={mfaLoading || !mfaPassword}
                className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                Rotate Recovery Codes
              </button>
              {!snapshot.mfaEnforced ? (
                <button
                  type="button"
                  onClick={handleDisableMfa}
                  disabled={mfaLoading || !mfaPassword}
                  className="rounded-md border border-red-300 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50"
                >
                  Disable MFA (Requires Recent Auth)
                </button>
              ) : (
                <span className="self-center text-xs text-slate-500">
                  MFA is enforced by account policy and cannot be disabled.
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {snapshot.hasPasswordAccount ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Change Password
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Requires recent authentication (within 10 minutes). Changing your password signs out other devices.
          </p>

          {pwError ? (
            <div
              role="alert"
              className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
            >
              {pwError}
            </div>
          ) : null}
          {pwMessage ? (
            <div
              role="status"
              className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
            >
              {pwMessage}
            </div>
          ) : null}

          <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
            <PasswordField
              id="sec-current-pw"
              name="currentPassword"
              label="Current password"
              value={currentPassword}
              onChange={setCurrentPassword}
              autoComplete="current-password"
              locale={locale}
              disabled={pwLoading}
            />
            <PasswordField
              id="sec-new-pw"
              name="newPassword"
              label="New password"
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              locale={locale}
              showRequirements
              disabled={pwLoading}
            />
            <PasswordField
              id="sec-confirm-pw"
              name="confirmNewPassword"
              label="Confirm new password"
              value={confirmNewPassword}
              onChange={setConfirmNewPassword}
              autoComplete="new-password"
              locale={locale}
              disabled={pwLoading}
            />
            <button
              type="submit"
              disabled={pwLoading}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {pwLoading ? dict.loading : "Update Password"}
            </button>
          </form>
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">
          Recent Security Events (Immutable Audit Trail)
        </h2>
        {snapshot.recentEvents.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No events recorded yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 text-xs">
            {snapshot.recentEvents.map((evt) => (
              <li
                key={evt.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="font-mono font-medium text-slate-800">
                  {evt.eventType}
                </span>
                <span className="text-slate-500">
                  {new Date(evt.occurredAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

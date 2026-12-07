"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";
import { PasswordField } from "./password-field";

interface ResetPasswordFormProps {
  readonly locale: UiLocale;
  readonly token: string | null;
}

export function ResetPasswordForm({ locale, token }: ResetPasswordFormProps) {
  const dict = getAuthDictionary(locale);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);

    if (!token) {
      setError("Missing or invalid password reset token.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        reset?: boolean;
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(
          data.error?.message ??
            "This password reset link is invalid, expired, or has already been used.",
        );
        return;
      }

      setSuccess(true);
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
      <h1 className="text-xl font-semibold text-slate-900">
        {dict.resetPasswordTitle}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        {dict.resetPasswordSubtitle}
      </p>

      {!token ? (
        <div
          role="alert"
          className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900"
        >
          No reset token was provided in this link.{" "}
          <Link href="/forgot-password" className="font-medium underline">
            Request a new password reset link
          </Link>
          .
        </div>
      ) : success ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <p className="font-medium">
            Your password has been updated and all prior sessions were revoked.
          </p>
          <Link
            href="/login"
            className="mt-2 inline-block text-xs font-semibold text-teal-800 underline"
          >
            {dict.navLogin} →
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error ? (
            <div
              role="alert"
              aria-live="assertive"
              className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          ) : null}

          <PasswordField
            id="reset-new-password"
            name="newPassword"
            label={dict.passwordLabel}
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
            locale={locale}
            showRequirements
            disabled={loading}
          />

          <PasswordField
            id="reset-confirm-password"
            name="confirmPassword"
            label={dict.confirmPasswordLabel}
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            locale={locale}
            disabled={loading}
          />

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {loading ? dict.loading : dict.resetPasswordSubmit}
          </button>
        </form>
      )}
    </div>
  );
}

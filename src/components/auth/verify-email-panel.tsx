"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";

interface VerifyEmailPanelProps {
  readonly locale: UiLocale;
  readonly token: string | null;
}

export function VerifyEmailPanel({ locale, token }: VerifyEmailPanelProps) {
  const dict = getAuthDictionary(locale);

  const [verifyState, setVerifyState] = useState<
    "idle" | "verifying" | "verified" | "error"
  >(token ? "verifying" : "idle");
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);

  const [resendEmail, setResendEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;

    async function verifyToken(): Promise<void> {
      try {
        const result = await authClient.verifyEmail({
          query: { token: token! },
        });
        if (!active) return;
        if (result.error) {
          setVerifyState("error");
          setVerifyMessage(
            "This verification link is invalid, expired, or has already been used.",
          );
          return;
        }
        setVerifyState("verified");
        setVerifyMessage(
          "Your email address has been verified. You can now sign in to MediSphere.",
        );
      } catch {
        if (!active) return;
        setVerifyState("error");
        setVerifyMessage(
          "Unable to complete email verification. Request a new link below.",
        );
      }
    }

    void verifyToken();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleResend(event: FormEvent): Promise<void> {
    event.preventDefault();
    setResendError(null);
    setResendMessage(null);
    setResendLoading(true);

    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: resendEmail }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        setResendError(
          data.error?.message ?? "Unable to send verification email.",
        );
        return;
      }

      setResendMessage(
        data.message ??
          "If an unverified eligible account exists, a new verification link has been sent.",
      );
      setResendEmail("");
    } catch {
      setResendError("A network error occurred. Please try again.");
    } finally {
      setResendLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h1 className="text-xl font-semibold text-slate-900">
          {dict.verifyEmailTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {dict.verifyEmailSubtitle}
        </p>

        {verifyState === "verifying" ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-md border border-sky-200 bg-sky-50 px-3.5 py-3 text-sm text-sky-900"
          >
            Verifying your email link...
          </div>
        ) : null}

        {verifyState === "verified" && verifyMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900"
          >
            <p className="font-medium">{verifyMessage}</p>
            <Link
              href="/login"
              className="mt-2 inline-block text-xs font-semibold text-teal-800 underline"
            >
              {dict.navLogin} →
            </Link>
          </div>
        ) : null}

        {verifyState === "error" && verifyMessage ? (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
          >
            {verifyMessage}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">
          {dict.resendVerificationTitle}
        </h2>

        {resendError ? (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {resendError}
          </div>
        ) : null}

        {resendMessage ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
          >
            {resendMessage}
          </div>
        ) : null}

        <form onSubmit={handleResend} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="resend-email"
              className="block text-sm font-medium text-slate-800"
            >
              {dict.emailLabel}
            </label>
            <input
              id="resend-email"
              type="email"
              autoComplete="email"
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              required
              disabled={resendLoading}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={resendLoading}
            className="w-full rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {resendLoading ? dict.loading : dict.resendVerificationSubmit}
          </button>
        </form>
      </div>
    </div>
  );
}

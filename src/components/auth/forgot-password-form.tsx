"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";

interface ForgotPasswordFormProps {
  readonly locale: UiLocale;
}

export function ForgotPasswordForm({ locale }: ForgotPasswordFormProps) {
  const dict = getAuthDictionary(locale);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(data.error?.message ?? "Unable to process password reset request.");
        return;
      }

      setMessage(
        data.message ??
          "If an eligible account exists, a single-use password reset link has been sent.",
      );
      setEmail("");
    } catch {
      setError("A network error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
      <h1 className="text-xl font-semibold text-slate-900">
        {dict.forgotPasswordTitle}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        {dict.forgotPasswordSubtitle}
      </p>

      {error ? (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          {error}
        </div>
      ) : null}

      {message ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-900"
        >
          {message}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="forgot-email"
            className="block text-sm font-medium text-slate-800"
          >
            {dict.emailLabel}
          </label>
          <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={loading}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {loading ? dict.loading : dict.forgotPasswordSubmit}
        </button>
      </form>

      <p className="mt-4 text-center text-xs text-slate-600">
        <Link href="/login" className="font-medium text-teal-700 hover:underline">
          ← {dict.navLogin}
        </Link>
      </p>
    </div>
  );
}

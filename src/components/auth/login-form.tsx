"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";
import { sanitizeRedirectPath } from "@/lib/redirects";
import { PasswordField } from "./password-field";

interface LoginFormProps {
  readonly locale: UiLocale;
  readonly nextPath: string;
  readonly googleOAuthEnabled: boolean;
}

export function LoginForm({
  locale,
  nextPath,
  googleOAuthEnabled,
}: LoginFormProps) {
  const router = useRouter();
  const dict = getAuthDictionary(locale);
  const safeNext = sanitizeRedirectPath(nextPath, "/account");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handlePasswordLogin(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe: true }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        authenticated?: boolean;
        twoFactorRequired?: boolean;
        error?: { message?: string };
      };

      if (!response.ok) {
        setErrorMessage(
          data.error?.message ?? "Unable to sign in. Please check your details.",
        );
        return;
      }

      if (data.twoFactorRequired) {
        setMfaRequired(true);
        setPassword("");
        return;
      }

      router.push(safeNext);
      router.refresh();
    } catch {
      setErrorMessage("A network error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setLoading(true);

    try {
      const trimmed = mfaCode.trim();
      const result = useBackupCode
        ? await authClient.twoFactor.verifyBackupCode({ code: trimmed })
        : await authClient.twoFactor.verifyTotp({ code: trimmed });

      if (result.error) {
        setErrorMessage(
          result.error.message ?? "Invalid verification code. Please try again.",
        );
        return;
      }

      router.push(safeNext);
      router.refresh();
    } catch {
      setErrorMessage("Unable to verify two-factor code. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn(): Promise<void> {
    if (!googleOAuthEnabled) return;
    setErrorMessage(null);
    setLoading(true);
    try {
      await authClient.signIn.social({
        provider: "google",
        callbackURL: safeNext,
      });
    } catch {
      setErrorMessage("Google sign-in could not be started.");
      setLoading(false);
    }
  }

  if (mfaRequired) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h1 className="text-xl font-semibold text-slate-900">
          {dict.mfaChallengeTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter the code from your authenticator app or a saved single-use recovery code.
        </p>

        {errorMessage ? (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            {errorMessage}
          </div>
        ) : null}

        <form onSubmit={handleMfaSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="mfa-code"
              className="block text-sm font-medium text-slate-800"
            >
              {useBackupCode ? "Recovery code" : dict.mfaCodeLabel}
            </label>
            <input
              id="mfa-code"
              type="text"
              inputMode={useBackupCode ? "text" : "numeric"}
              autoComplete="one-time-code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              required
              disabled={loading}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm tracking-widest text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {loading ? dict.loading : dict.mfaVerifySubmit}
          </button>

          <button
            type="button"
            onClick={() => {
              setUseBackupCode((prev) => !prev);
              setMfaCode("");
              setErrorMessage(null);
            }}
            className="w-full text-center text-xs font-medium text-teal-700 hover:underline"
          >
            {useBackupCode ? dict.mfaUseTotpCode : dict.mfaUseBackupCode}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
      <h1 className="text-xl font-semibold text-slate-900">{dict.loginTitle}</h1>
      <p className="mt-1 text-sm text-slate-600">{dict.loginSubtitle}</p>

      {errorMessage ? (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
        >
          {errorMessage}
        </div>
      ) : null}

      <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-slate-800"
          >
            {dict.emailLabel}
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={loading}
            className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none disabled:bg-slate-100"
          />
        </div>

        <PasswordField
          id="login-password"
          name="password"
          label={dict.passwordLabel}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          locale={locale}
          disabled={loading}
        />

        <div className="flex items-center justify-between text-xs">
          <Link
            href="/forgot-password"
            className="font-medium text-teal-700 hover:underline"
          >
            {dict.forgotPasswordLink}
          </Link>
          <Link
            href="/verify-email"
            className="font-medium text-slate-600 hover:underline"
          >
            {dict.verifyEmailTitle}
          </Link>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {loading ? dict.loading : dict.loginSubmit}
        </button>
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4">
        {googleOAuthEnabled ? (
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            {dict.googleSignInButton}
          </button>
        ) : (
          <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
            {dict.googleDisabledNotice}
          </p>
        )}
      </div>

      <p className="mt-4 text-center text-xs text-slate-600">
        <Link
          href="/register"
          className="font-medium text-teal-700 hover:underline"
        >
          {dict.createAccountLink}
        </Link>
      </p>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { getAuthDictionary, type UiLocale } from "@/lib/i18n/auth-messages";
import { PasswordField } from "./password-field";

export type RegistrationFormIntent = "PATIENT" | "DOCTOR" | "ORGANIZATION";

interface RegisterFormProps {
  readonly intent: RegistrationFormIntent;
  readonly locale: UiLocale;
}

export function RegisterForm({ intent, locale }: RegisterFormProps) {
  const dict = getAuthDictionary(locale);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isAdultConfirmed, setIsAdultConfirmed] = useState(false);
  const [bmdcRegistrationNumber, setBmdcRegistrationNumber] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationType, setOrganizationType] = useState<
    "CLINIC" | "HOSPITAL" | "DIAGNOSTIC_CENTER" | "CORPORATE_HEALTH"
  >("CLINIC");

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const heading =
    intent === "DOCTOR"
      ? dict.registerDoctorTitle
      : intent === "ORGANIZATION"
        ? dict.registerOrgTitle
        : dict.registerPatientTitle;

  const description =
    intent === "DOCTOR"
      ? dict.registerDoctorDesc
      : intent === "ORGANIZATION"
        ? dict.registerOrgDesc
        : dict.registerPatientDesc;

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    if (!isAdultConfirmed) {
      setErrorMessage(dict.adultConfirmLabel);
      return;
    }

    setLoading(true);
    try {
      const payload =
        intent === "DOCTOR"
          ? {
              intent,
              name,
              email,
              password,
              preferredLocale: locale === "bn" ? "BN_BD" : "EN_BD",
              isAdultConfirmed: true as const,
              ...(bmdcRegistrationNumber.trim()
                ? { bmdcRegistrationNumber: bmdcRegistrationNumber.trim() }
                : {}),
              ...(specialty.trim() ? { specialty: specialty.trim() } : {}),
            }
          : intent === "ORGANIZATION"
            ? {
                intent,
                name,
                email,
                password,
                preferredLocale: locale === "bn" ? "BN_BD" : "EN_BD",
                isAdultConfirmed: true as const,
                organizationName: organizationName.trim(),
                organizationType,
              }
            : {
                intent,
                name,
                email,
                password,
                preferredLocale: locale === "bn" ? "BN_BD" : "EN_BD",
                isAdultConfirmed: true as const,
              };

      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        accepted?: boolean;
        message?: string;
        error?: { message?: string };
      };

      if (!response.ok) {
        setErrorMessage(
          data.error?.message ?? "Registration could not be completed.",
        );
        return;
      }

      setSubmittedMessage(data.message ?? dict.registerSubmittedMessage);
      setPassword("");
      setConfirmPassword("");
    } catch {
      setErrorMessage("A network error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">{heading}</h1>
        <Link
          href="/register"
          className="text-xs font-medium text-teal-700 hover:underline"
        >
          ← All pathways
        </Link>
      </div>
      <p className="mt-1 text-sm text-slate-600">{description}</p>

      {intent === "DOCTOR" ? (
        <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {dict.registerDoctorDisclaimer}
        </div>
      ) : null}

      {intent === "ORGANIZATION" ? (
        <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          {dict.registerOrgDisclaimer}
        </div>
      ) : null}

      {submittedMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-5 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <p className="font-medium">{submittedMessage}</p>
          <p className="mt-2 text-xs text-emerald-800">
            Verify your email before signing in.
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            <Link
              href="/verify-email"
              className="font-medium text-teal-800 underline"
            >
              {dict.verifyEmailTitle}
            </Link>
            <Link href="/login" className="font-medium text-teal-800 underline">
              {dict.navLogin}
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              aria-live="assertive"
              className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          ) : null}

          <div>
            <label
              htmlFor="reg-name"
              className="block text-sm font-medium text-slate-800"
            >
              {dict.fullNameLabel}
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              disabled={loading}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="reg-email"
              className="block text-sm font-medium text-slate-800"
            >
              {dict.emailLabel}
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading}
              className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
            />
          </div>

          {intent === "DOCTOR" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-bmdc"
                  className="block text-sm font-medium text-slate-800"
                >
                  {dict.bmdcLabel}
                </label>
                <input
                  id="reg-bmdc"
                  type="text"
                  value={bmdcRegistrationNumber}
                  onChange={(e) => setBmdcRegistrationNumber(e.target.value)}
                  disabled={loading}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-specialty"
                  className="block text-sm font-medium text-slate-800"
                >
                  {dict.specialtyLabel}
                </label>
                <input
                  id="reg-specialty"
                  type="text"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  disabled={loading}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
                />
              </div>
            </div>
          ) : null}

          {intent === "ORGANIZATION" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="reg-org-name"
                  className="block text-sm font-medium text-slate-800"
                >
                  {dict.orgNameLabel}
                </label>
                <input
                  id="reg-org-name"
                  type="text"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  required
                  disabled={loading}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="reg-org-type"
                  className="block text-sm font-medium text-slate-800"
                >
                  {dict.orgTypeLabel}
                </label>
                <select
                  id="reg-org-type"
                  value={organizationType}
                  onChange={(e) =>
                    setOrganizationType(
                      e.target.value as
                        | "CLINIC"
                        | "HOSPITAL"
                        | "DIAGNOSTIC_CENTER"
                        | "CORPORATE_HEALTH",
                    )
                  }
                  disabled={loading}
                  className="mt-1.5 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none"
                >
                  <option value="CLINIC">Clinic</option>
                  <option value="HOSPITAL">Hospital</option>
                  <option value="DIAGNOSTIC_CENTER">Diagnostic Center</option>
                  <option value="CORPORATE_HEALTH">Corporate Health</option>
                </select>
              </div>
            </div>
          ) : null}

          <PasswordField
            id="reg-password"
            name="password"
            label={dict.passwordLabel}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            locale={locale}
            showRequirements
            disabled={loading}
          />

          <PasswordField
            id="reg-confirm-password"
            name="confirmPassword"
            label={dict.confirmPasswordLabel}
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            locale={locale}
            disabled={loading}
          />

          <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3">
            <input
              id="reg-adult-confirm"
              type="checkbox"
              checked={isAdultConfirmed}
              onChange={(e) => setIsAdultConfirmed(e.target.checked)}
              required
              disabled={loading}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <label
              htmlFor="reg-adult-confirm"
              className="text-xs text-slate-700"
            >
              {dict.adultConfirmLabel}
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
          >
            {loading ? dict.loading : dict.registerSubmit}
          </button>
        </form>
      )}
    </div>
  );
}

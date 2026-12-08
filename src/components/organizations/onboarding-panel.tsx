"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { UiLocale } from "@/lib/i18n/auth-messages";
import { getWorkspaceUiCopy } from "@/lib/i18n/workspace-messages";

export interface OnboardingAppItem {
  readonly id: string;
  readonly organizationName: string;
  readonly legalBusinessName: string | null;
  readonly organizationType: string;
  readonly status: string;
  readonly additionalInfoNotes: string | null;
  readonly rejectionReason: string | null;
  readonly createdAt: string;
  readonly approvedOrganization: {
    readonly id: string;
    readonly slug: string;
    readonly name: string;
    readonly status: string;
  } | null;
}

export function OrganizationOnboardingPanel({
  locale,
  applications,
}: {
  readonly locale: UiLocale;
  readonly applications: readonly OnboardingAppItem[];
}) {
  const router = useRouter();
  const copy = getWorkspaceUiCopy(locale);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [organizationName, setOrganizationName] = useState("");
  const [legalBusinessName, setLegalBusinessName] = useState("");
  const [organizationType, setOrganizationType] = useState("CLINIC");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [licensingAuthority, setLicensingAuthority] = useState("DGHS");
  const [businessAddress, setBusinessAddress] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [representativeName, setRepresentativeName] = useState("");
  const [representativeTitle, setRepresentativeTitle] = useState("");

  async function onSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/organization/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationName,
          legalBusinessName,
          organizationType,
          registrationNumber,
          licensingAuthority,
          businessAddress,
          contactEmail,
          contactPhone,
          representativeName,
          representativeTitle,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setErrorMsg(json.error?.message ?? "Failed to submit application.");
        return;
      }
      setSuccessMsg(
        "Onboarding application submitted in PENDING_VERIFICATION status.",
      );
      setOrganizationName("");
      setLegalBusinessName("");
      setRegistrationNumber("");
      setBusinessAddress("");
      router.refresh();
    } catch {
      setErrorMsg("Network error submitting application.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          {copy.onboardingTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-600">{copy.onboardingSubtitle}</p>

        {errorMsg ? (
          <div
            role="alert"
            className="mt-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {errorMsg}
          </div>
        ) : null}
        {successMsg ? (
          <div
            role="status"
            className="mt-4 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-800"
          >
            {successMsg}
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-700">
            Organization Name
            <input
              required
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Legal Business Name
            <input
              required
              value={legalBusinessName}
              onChange={(e) => setLegalBusinessName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Organization Type
            <select
              value={organizationType}
              onChange={(e) => setOrganizationType(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="CLINIC">Clinic</option>
              <option value="HOSPITAL">Hospital</option>
              <option value="DIAGNOSTIC_CENTER">Diagnostic Center</option>
              <option value="MEDICAL_PRACTICE">Medical Practice</option>
              <option value="HEALTHCARE_ORGANIZATION">
                Healthcare Organization
              </option>
              <option value="CORPORATE_HEALTH">Corporate Health</option>
              <option value="PHARMACY">Pharmacy (Reserved)</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-700">
            Registration / License Number
            <input
              required
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Licensing Authority
            <input
              required
              value={licensingAuthority}
              onChange={(e) => setLicensingAuthority(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Business Address
            <input
              required
              value={businessAddress}
              onChange={(e) => setBusinessAddress(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Official Contact Email
            <input
              required
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Contact Phone
            <input
              required
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Authorized Representative Name
            <input
              required
              value={representativeName}
              onChange={(e) => setRepresentativeName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Representative Title
            <input
              required
              value={representativeTitle}
              onChange={(e) => setRepresentativeTitle(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {submitting ? copy.loadingText : copy.submitButton}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">
          Your Submitted Applications
        </h2>
        {applications.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">{copy.emptyList}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Organization
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Type
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Notes
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {applications.map((app) => (
                  <tr key={app.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {app.organizationName}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {app.organizationType}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-teal-800">
                      {app.status}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {app.rejectionReason ??
                        app.additionalInfoNotes ??
                        (app.approvedOrganization
                          ? `Approved workspace: /${app.approvedOrganization.slug}`
                          : "Awaiting compliance review")}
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

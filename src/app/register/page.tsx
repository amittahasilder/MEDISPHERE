import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { getAuthDictionary } from "@/lib/i18n/auth-messages";
import { getServerUiLocale } from "@/lib/i18n/server-locale";

export const dynamic = "force-dynamic";

export default async function RegisterHubPage() {
  const locale = await getServerUiLocale();
  const dict = getAuthDictionary(locale);

  const pathways = [
    {
      href: "/register/patient",
      title: dict.registerPatientTitle,
      description: dict.registerPatientDesc,
      badge: "Individual Identity",
    },
    {
      href: "/register/doctor",
      title: dict.registerDoctorTitle,
      description: dict.registerDoctorDesc,
      badge: "Unverified Application",
    },
    {
      href: "/register/organization",
      title: dict.registerOrgTitle,
      description: dict.registerOrgDesc,
      badge: "Pending Onboarding",
    },
  ];

  return (
    <AuthShell locale={locale} maxWidthClass="max-w-3xl">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h1 className="text-xl font-semibold text-slate-900">
          {dict.registerHubTitle}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          {dict.registerHubSubtitle}
        </p>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {pathways.map((pathway) => (
            <Link
              key={pathway.href}
              href={pathway.href}
              className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-4 transition hover:border-teal-600 hover:bg-white"
            >
              <div>
                <span className="inline-block rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-medium text-teal-800">
                  {pathway.badge}
                </span>
                <h2 className="mt-3 text-base font-semibold text-slate-900">
                  {pathway.title}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {pathway.description}
                </p>
              </div>
              <span className="mt-4 text-xs font-semibold text-teal-700">
                Continue →
              </span>
            </Link>
          ))}
        </div>

        <p className="mt-5 rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
          {dict.noChildSignupNotice}
        </p>

        <p className="mt-4 text-center text-xs text-slate-600">
          Already registered?{" "}
          <Link
            href="/login"
            className="font-medium text-teal-700 hover:underline"
          >
            {dict.navLogin}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}

import { AuthShell } from "@/components/auth/auth-shell";
import { RegisterForm } from "@/components/auth/register-form";
import { getServerUiLocale } from "@/lib/i18n/server-locale";

export const dynamic = "force-dynamic";

export default async function RegisterPatientPage() {
  const locale = await getServerUiLocale();
  return (
    <AuthShell locale={locale}>
      <RegisterForm intent="PATIENT" locale={locale} />
    </AuthShell>
  );
}

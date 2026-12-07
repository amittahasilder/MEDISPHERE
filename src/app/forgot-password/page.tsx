import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { getServerUiLocale } from "@/lib/i18n/server-locale";

export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const locale = await getServerUiLocale();
  return (
    <AuthShell locale={locale}>
      <ForgotPasswordForm locale={locale} />
    </AuthShell>
  );
}

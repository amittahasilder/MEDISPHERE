import { AuthShell } from "@/components/auth/auth-shell";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { getServerUiLocale } from "@/lib/i18n/server-locale";

export const dynamic = "force-dynamic";

interface ResetPasswordPageProps {
  readonly searchParams: Promise<{ readonly token?: string }>;
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const [locale, params] = await Promise.all([
    getServerUiLocale(),
    searchParams,
  ]);
  const token =
    typeof params.token === "string" && params.token.trim().length > 0
      ? params.token.trim()
      : null;

  return (
    <AuthShell locale={locale}>
      <ResetPasswordForm locale={locale} token={token} />
    </AuthShell>
  );
}

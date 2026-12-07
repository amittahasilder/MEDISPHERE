import { AuthShell } from "@/components/auth/auth-shell";
import { VerifyEmailPanel } from "@/components/auth/verify-email-panel";
import { getServerUiLocale } from "@/lib/i18n/server-locale";

export const dynamic = "force-dynamic";

interface VerifyEmailPageProps {
  readonly searchParams: Promise<{ readonly token?: string }>;
}

export default async function VerifyEmailPage({
  searchParams,
}: VerifyEmailPageProps) {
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
      <VerifyEmailPanel locale={locale} token={token} />
    </AuthShell>
  );
}

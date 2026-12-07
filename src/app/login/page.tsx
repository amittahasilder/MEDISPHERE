import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";
import { getServerUiLocale } from "@/lib/i18n/server-locale";
import { sanitizeRedirectPath } from "@/lib/redirects";
import { isGoogleOAuthConfigured } from "@/platform/config/env";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  readonly searchParams: Promise<{ readonly next?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const [locale, params] = await Promise.all([
    getServerUiLocale(),
    searchParams,
  ]);
  const safeNext = sanitizeRedirectPath(params.next, "/account");
  const googleOAuthEnabled = isGoogleOAuthConfigured();

  return (
    <AuthShell locale={locale}>
      <LoginForm
        locale={locale}
        nextPath={safeNext}
        googleOAuthEnabled={googleOAuthEnabled}
      />
    </AuthShell>
  );
}

import { AuthShell } from "@/components/auth/auth-shell";
import { AccountBillingPanel } from "@/components/billing/account-billing-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AccountBillingPage() {
  const { locale } = await requireVerifiedPageActor("/account/billing");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <AccountBillingPanel locale={locale} />
    </AuthShell>
  );
}

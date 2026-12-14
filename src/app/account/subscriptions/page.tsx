import { AuthShell } from "@/components/auth/auth-shell";
import { AccountSubscriptionsPanel } from "@/components/billing/account-subscriptions-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AccountSubscriptionsPage() {
  const { locale } = await requireVerifiedPageActor("/account/subscriptions");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <AccountSubscriptionsPanel locale={locale} />
    </AuthShell>
  );
}

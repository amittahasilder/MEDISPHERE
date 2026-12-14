import { AuthShell } from "@/components/auth/auth-shell";
import { OrganizationSubscriptionPanel } from "@/components/billing/org-subscription-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function OrganizationSubscriptionPage() {
  const { locale } = await requireVerifiedPageActor(
    "/organization/subscription",
  );
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <OrganizationSubscriptionPanel locale={locale} />
    </AuthShell>
  );
}

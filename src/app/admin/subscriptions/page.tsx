import { AuthShell } from "@/components/auth/auth-shell";
import { AdminSubscriptionsPanel } from "@/components/billing/admin-subscriptions-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AdminSubscriptionsPage() {
  const { locale } = await requireVerifiedPageActor("/admin/subscriptions");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-6xl">
      <AdminSubscriptionsPanel locale={locale} />
    </AuthShell>
  );
}

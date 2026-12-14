import { AuthShell } from "@/components/auth/auth-shell";
import { AdminBillingPanel } from "@/components/billing/admin-billing-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AdminBillingPage() {
  const { locale } = await requireVerifiedPageActor("/admin/billing");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-6xl">
      <AdminBillingPanel locale={locale} />
    </AuthShell>
  );
}

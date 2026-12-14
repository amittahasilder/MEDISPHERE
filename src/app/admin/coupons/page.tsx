import { AuthShell } from "@/components/auth/auth-shell";
import { AdminCouponsPanel } from "@/components/billing/admin-coupons-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AdminCouponsPage() {
  const { locale } = await requireVerifiedPageActor("/admin/coupons");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-6xl">
      <AdminCouponsPanel locale={locale} />
    </AuthShell>
  );
}

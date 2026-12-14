import { AuthShell } from "@/components/auth/auth-shell";
import { AdminPlansPanel } from "@/components/billing/admin-plans-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AdminPlansPage() {
  const { locale } = await requireVerifiedPageActor("/admin/plans");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-6xl">
      <AdminPlansPanel locale={locale} />
    </AuthShell>
  );
}

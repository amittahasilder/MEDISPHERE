import { AuthShell } from "@/components/auth/auth-shell";
import { AccountInvoicesPanel } from "@/components/billing/account-invoices-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";

export const dynamic = "force-dynamic";

export default async function AccountInvoicesPage() {
  const { locale } = await requireVerifiedPageActor("/account/invoices");
  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <AccountInvoicesPanel locale={locale} />
    </AuthShell>
  );
}

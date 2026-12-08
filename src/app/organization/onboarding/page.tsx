import { AuthShell } from "@/components/auth/auth-shell";
import { OrganizationOnboardingPanel } from "@/components/organizations/onboarding-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { listMyOrganizationApplications } from "@/modules/organizations";

export const dynamic = "force-dynamic";

export default async function OrganizationOnboardingPage() {
  const { actor, locale } = await requireVerifiedPageActor(
    "/organization/onboarding",
  );
  const applications = await listMyOrganizationApplications({ actor });

  const serialized = applications.map((a) => ({
    id: a.id,
    organizationName: a.organizationName,
    legalBusinessName: a.legalBusinessName,
    organizationType: a.organizationType,
    status: a.status,
    additionalInfoNotes: a.additionalInfoNotes,
    rejectionReason: a.rejectionReason,
    createdAt: a.createdAt.toISOString(),
    approvedOrganization: a.approvedOrganization,
  }));

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <OrganizationOnboardingPanel locale={locale} applications={serialized} />
    </AuthShell>
  );
}

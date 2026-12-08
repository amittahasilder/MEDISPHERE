import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { OrganizationSettingsPanel } from "@/components/organizations/settings-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { getOrganizationSettingsOverview } from "@/modules/organizations";
import {
  ORGANIZATION_PERMISSIONS,
  hasOrganizationPermission,
} from "@/platform/authz";

export const dynamic = "force-dynamic";

export default async function OrganizationSettingsPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/organization/settings",
  );

  let overview: Awaited<
    ReturnType<typeof getOrganizationSettingsOverview>
  > | null = null;
  let denialMessage: string | null = null;

  try {
    overview = await getOrganizationSettingsOverview({ actor, requestId });
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : "Organization workspace access is required.";
  }

  if (!overview) {
    return (
      <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-3xl">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <p className="font-semibold">{denialMessage}</p>
          <Link
            href="/account/workspaces"
            className="mt-3 inline-block font-medium text-teal-800 underline"
          >
            Select an active organization workspace
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <OrganizationSettingsPanel
        locale={locale}
        organizationName={overview.organization.name}
        organizationType={overview.organization.type}
        organizationSlug={overview.organization.slug}
        role={overview.role}
        activeMembers={overview.counts.activeMembers}
        activeBranches={overview.counts.activeBranches}
        maxStaffSeats={overview.entitlements.maxStaffSeats}
        maxBranches={overview.entitlements.maxBranches}
        canEdit={hasOrganizationPermission(
          overview.role,
          ORGANIZATION_PERMISSIONS.ORG_SETTINGS_WRITE,
        )}
        settings={overview.settings.map((s) => ({
          id: s.id,
          settingKey: s.settingKey,
          settingValue: s.settingValue,
          updatedAt: s.updatedAt.toISOString(),
        }))}
      />
    </AuthShell>
  );
}

import { AuthShell } from "@/components/auth/auth-shell";
import { WorkspaceSwitcherPanel } from "@/components/workspaces/workspace-switcher-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import {
  listAuthorizedWorkspaces,
  listMyPendingInvitations,
} from "@/modules/organizations";

export const dynamic = "force-dynamic";

export default async function AccountWorkspacesPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/account/workspaces",
  );

  const [overview, myInvitations] = await Promise.all([
    listAuthorizedWorkspaces({ actor, requestId }),
    listMyPendingInvitations({ actor, requestId }),
  ]);

  const serializedInvites = myInvitations.map((inv) => ({
    id: inv.id,
    email: inv.email,
    role: inv.role,
    expiresAt: inv.expiresAt.toISOString(),
    organization: {
      id: inv.organization.id,
      name: inv.organization.name,
      type: inv.organization.type,
    },
    assignedBranch: inv.assignedBranch
      ? { code: inv.assignedBranch.code, name: inv.assignedBranch.name }
      : null,
  }));

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <WorkspaceSwitcherPanel
        locale={locale}
        activeOrganizationId={overview.activeOrganizationId}
        activeBranchId={overview.activeBranchId}
        organizations={overview.authorizedOrganizations}
        pendingInvitations={serializedInvites}
      />
    </AuthShell>
  );
}

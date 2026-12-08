import { AuthShell } from "@/components/auth/auth-shell";
import { OrganizationInvitationsPanel } from "@/components/organizations/invitations-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import {
  listOrganizationBranches,
  listOrganizationInvitations,
} from "@/modules/organizations";

export const dynamic = "force-dynamic";

export default async function OrganizationInvitationsPage(props: {
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ actor, locale, requestId }, search] = await Promise.all([
    requireVerifiedPageActor("/organization/invitations"),
    props.searchParams,
  ]);

  let canManageOrgInvites = false;
  let organizationName: string | null = null;
  let sentInvitations: {
    id: string;
    email: string;
    role: string;
    status: string;
    expiresAt: string;
    assignedBranch: { code: string; name: string } | null;
  }[] = [];
  let branches: { id: string; code: string; name: string }[] = [];

  if (actor.activeOrganizationId) {
    try {
      const [invResult, branchResult] = await Promise.all([
        listOrganizationInvitations({ actor, requestId }),
        listOrganizationBranches({ actor, requestId }),
      ]);
      canManageOrgInvites = true;
      organizationName = invResult.organizationName;
      sentInvitations = invResult.invitations.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        status: i.status,
        expiresAt: i.expiresAt.toISOString(),
        assignedBranch: i.assignedBranch
          ? { code: i.assignedBranch.code, name: i.assignedBranch.name }
          : null,
      }));
      branches = branchResult.branches.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
      }));
    } catch {
      canManageOrgInvites = false;
    }
  }

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <OrganizationInvitationsPanel
        locale={locale}
        initialToken={search.token ?? ""}
        canManageOrgInvites={canManageOrgInvites}
        organizationName={organizationName}
        sentInvitations={sentInvitations}
        branches={branches}
      />
    </AuthShell>
  );
}

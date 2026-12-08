import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { OrganizationMembersPanel } from "@/components/organizations/members-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { listOrganizationMembers } from "@/modules/organizations";
import {
  ORGANIZATION_PERMISSIONS,
  hasOrganizationPermission,
} from "@/platform/authz";

export const dynamic = "force-dynamic";

export default async function OrganizationMembersPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/organization/members",
  );

  let result: Awaited<ReturnType<typeof listOrganizationMembers>> | null = null;
  let denialMessage: string | null = null;

  try {
    result = await listOrganizationMembers({ actor, requestId });
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : "Organization workspace access is required.";
  }

  if (!result) {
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
      <OrganizationMembersPanel
        locale={locale}
        organizationName={result.organizationName}
        actorUserId={actor.userId}
        actorRole={result.actorRole}
        canManage={hasOrganizationPermission(
          result.actorRole,
          ORGANIZATION_PERMISSIONS.ORG_MEMBERS_MANAGE,
        )}
        members={result.members}
      />
    </AuthShell>
  );
}

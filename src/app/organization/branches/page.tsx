import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { OrganizationBranchesPanel } from "@/components/organizations/branches-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { listOrganizationBranches } from "@/modules/organizations";
import {
  ORGANIZATION_PERMISSIONS,
  hasOrganizationPermission,
} from "@/platform/authz";
import { resolveVerifiedOrganizationContext } from "@/platform/authz/server";

export const dynamic = "force-dynamic";

export default async function OrganizationBranchesPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/organization/branches",
  );

  let data: {
    ctx: Awaited<ReturnType<typeof resolveVerifiedOrganizationContext>>;
    result: Awaited<ReturnType<typeof listOrganizationBranches>>;
  } | null = null;
  let denialMessage: string | null = null;

  try {
    const [ctx, result] = await Promise.all([
      resolveVerifiedOrganizationContext(actor, { requestId }),
      listOrganizationBranches({ actor, requestId }),
    ]);
    data = { ctx, result };
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : "Organization workspace access is required.";
  }

  if (!data) {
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
      <OrganizationBranchesPanel
        locale={locale}
        organizationName={data.result.organizationName}
        canManage={hasOrganizationPermission(
          data.ctx.role,
          ORGANIZATION_PERMISSIONS.ORG_BRANCHES_MANAGE,
        )}
        branches={data.result.branches}
      />
    </AuthShell>
  );
}

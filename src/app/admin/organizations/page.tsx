import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { AdminOrganizationsPanel } from "@/components/admin/admin-organizations-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { listOrganizationReviewQueue } from "@/modules/organizations";

export const dynamic = "force-dynamic";

export default async function AdminOrganizationsPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/admin/organizations",
  );

  let queue: Awaited<ReturnType<typeof listOrganizationReviewQueue>> | null =
    null;
  let denialMessage: string | null = null;

  try {
    queue = await listOrganizationReviewQueue({ actor, requestId });
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : "Platform compliance authorization and MFA are required.";
  }

  if (!queue) {
    return (
      <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-3xl">
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900">
          <p className="font-semibold">{denialMessage}</p>
          <Link
            href="/account/security"
            className="mt-3 inline-block font-medium text-teal-800 underline"
          >
            Verify MFA &amp; Account Security
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <AdminOrganizationsPanel
        locale={locale}
        applications={queue.applications.map((a) => ({
          id: a.id,
          organizationName: a.organizationName,
          organizationType: a.organizationType,
          registrationNumber: a.registrationNumber,
          licensingAuthority: a.licensingAuthority,
          status: a.status,
          applicantEmail: a.applicant.email,
        }))}
        organizations={queue.organizations.map((o) => ({
          id: o.id,
          slug: o.slug,
          name: o.name,
          type: o.type,
          status: o.status,
          branchCount: o._count.branches,
          memberCount: o._count.members,
        }))}
      />
    </AuthShell>
  );
}

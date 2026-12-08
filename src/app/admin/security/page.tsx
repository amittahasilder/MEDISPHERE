import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { AdminSecurityPanel } from "@/components/admin/admin-security-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import {
  listPlatformRoleUsers,
  listSecurityAuditOverview,
} from "@/modules/admin";
import {
  PLATFORM_PERMISSIONS,
  hasPlatformPermission,
} from "@/platform/authz";

export const dynamic = "force-dynamic";

export default async function AdminSecurityPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/admin/security",
  );

  const canManageRoles = hasPlatformPermission(
    actor.platformRoles,
    PLATFORM_PERMISSIONS.PLATFORM_ROLES_MANAGE,
  );

  let data: {
    auditOverview: Awaited<ReturnType<typeof listSecurityAuditOverview>>;
    roleOverview: Awaited<ReturnType<typeof listPlatformRoleUsers>>;
  } | null = null;
  let denialMessage: string | null = null;

  try {
    const [auditOverview, roleOverview] = await Promise.all([
      listSecurityAuditOverview({ actor, requestId }),
      hasPlatformPermission(
        actor.platformRoles,
        PLATFORM_PERMISSIONS.PLATFORM_ROLES_READ,
      )
        ? listPlatformRoleUsers({ actor, requestId })
        : Promise.resolve({ assignments: [], privilegedUsers: [] }),
    ]);
    data = { auditOverview, roleOverview };
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : "Security audit authorization and MFA are required.";
  }

  if (!data) {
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
      <AdminSecurityPanel
        locale={locale}
        canManageRoles={canManageRoles}
        actorUserId={actor.userId}
        assignments={data.roleOverview.assignments.map((a) => ({
          id: a.id,
          role: a.role,
          userId: a.userId,
          userName: a.user.name,
          userEmail: a.user.email,
          mfaEnforced: a.user.mfaEnforced,
        }))}
        auditEvents={data.auditOverview.auditEvents.slice(0, 40).map((e) => ({
          id: e.id,
          category: e.category,
          action: e.action,
          targetType: e.targetType,
          targetId: e.targetId,
          occurredAt: e.occurredAt.toISOString(),
        }))}
      />
    </AuthShell>
  );
}

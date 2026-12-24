import Link from "next/link";
import { AdminGuardiansPanel } from "@/components/admin/admin-guardians-panel";
import { AuthShell } from "@/components/auth/auth-shell";
import { getPatientPortalMessages } from "@/lib/i18n/patient-portal-messages";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { listGuardianVerificationQueue } from "@/modules/patients";

export const dynamic = "force-dynamic";

export default async function AdminGuardiansPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/admin/guardians",
  );
  const pm = getPatientPortalMessages(locale);

  let queue: Awaited<ReturnType<typeof listGuardianVerificationQueue>> | null =
    null;
  let denialMessage: string | null = null;

  try {
    queue = await listGuardianVerificationQueue({ actor, requestId });
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : pm.adminGuardians.deniedTitle;
  }

  if (!queue) {
    return (
      <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-3xl">
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-900"
        >
          <p className="font-semibold">{denialMessage}</p>
          <Link
            href="/account/security"
            className="mt-3 inline-block font-semibold text-teal-800 underline"
          >
            {pm.adminGuardians.securityLink}
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-5xl">
      <AdminGuardiansPanel
        locale={locale}
        initialQueue={queue.map((item) => ({
          id: item.id,
          minorPatientId: item.minorPatientId,
          guardianUserId: item.guardianUserId,
          relationshipType: item.relationshipType,
          verificationStatus: item.verificationStatus,
          authorityScope: item.authorityScope,
          isDisputed: item.isDisputed,
          disputeReason: item.disputeReason,
          verificationEvidenceNote: item.verificationEvidenceNote,
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        }))}
      />
    </AuthShell>
  );
}

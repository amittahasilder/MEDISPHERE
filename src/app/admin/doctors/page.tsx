import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { AdminDoctorsPanel } from "@/components/admin/admin-doctors-panel";
import { requireVerifiedPageActor } from "@/lib/server/page-actor";
import { listDoctorVerificationQueue } from "@/modules/doctors";

export const dynamic = "force-dynamic";

export default async function AdminDoctorsPage() {
  const { actor, locale, requestId } = await requireVerifiedPageActor(
    "/admin/doctors",
  );

  let queue: Awaited<ReturnType<typeof listDoctorVerificationQueue>> | null =
    null;
  let denialMessage: string | null = null;

  try {
    queue = await listDoctorVerificationQueue({ actor, requestId });
  } catch (error) {
    denialMessage =
      error instanceof Error
        ? error.message
        : "Doctor compliance authorization and MFA are required.";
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
      <AdminDoctorsPanel
        locale={locale}
        applications={queue.applications.map((a) => ({
          id: a.id,
          doctorName: a.user.name,
          doctorEmail: a.user.email,
          bmdcRegistrationNumber: a.bmdcRegistrationNumber,
          registrationAuthority: a.registrationAuthority,
          specialty: a.specialty,
          verificationStatus: a.verificationStatus,
        }))}
      />
    </AuthShell>
  );
}

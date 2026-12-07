import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  AccountProfilePanel,
  type AccountProfileSnapshot,
} from "@/components/auth/account-profile-panel";
import { AuthShell } from "@/components/auth/auth-shell";
import { getServerUiLocale } from "@/lib/i18n/server-locale";
import { resolveAuthenticatedActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const [reqHeaders, locale] = await Promise.all([
    headers(),
    getServerUiLocale(),
  ]);

  const actor = await resolveAuthenticatedActor(reqHeaders);
  if (!actor || actor.accountStatus !== "ACTIVE") {
    redirect("/login?next=/account");
  }
  if (!actor.emailVerified) {
    redirect("/verify-email");
  }

  const prisma = getPrismaClient();
  const dbUser = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerified: true,
      twoFactorEnabled: true,
      accountStatus: true,
      platformRole: true,
      profile: {
        select: {
          preferredLocale: true,
          registrationIntent: true,
          phoneNumber: true,
        },
      },
      doctorApplication: {
        select: {
          verificationStatus: true,
          bmdcRegistrationNumber: true,
          specialty: true,
        },
      },
      organizationOnboardingReqs: {
        select: {
          id: true,
          organizationName: true,
          organizationType: true,
          status: true,
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  });

  if (!dbUser) {
    redirect("/login?next=/account");
  }

  const snapshot: AccountProfileSnapshot = {
    id: dbUser.id,
    name: dbUser.name,
    email: dbUser.email,
    emailVerified: dbUser.emailVerified,
    twoFactorEnabled: dbUser.twoFactorEnabled,
    accountStatus: dbUser.accountStatus,
    platformRole: dbUser.platformRole,
    preferredLocale: dbUser.profile?.preferredLocale ?? "EN_BD",
    registrationIntent: dbUser.profile?.registrationIntent ?? "PATIENT",
    phoneNumber: dbUser.profile?.phoneNumber ?? null,
    doctorApplication: dbUser.doctorApplication,
    organizationRequests: dbUser.organizationOnboardingReqs,
  };

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-3xl">
      <AccountProfilePanel locale={locale} profile={snapshot} />
    </AuthShell>
  );
}

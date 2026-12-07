import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import {
  SecurityPanel,
  type SecurityOverviewSnapshot,
} from "@/components/auth/security-panel";
import { getServerUiLocale } from "@/lib/i18n/server-locale";
import {
  isRecentAuthenticationSatisfied,
  resolveAuthenticatedActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";

export const dynamic = "force-dynamic";

export default async function AccountSecurityPage() {
  const [reqHeaders, locale] = await Promise.all([
    headers(),
    getServerUiLocale(),
  ]);

  const actor = await resolveAuthenticatedActor(reqHeaders);
  if (!actor || actor.accountStatus !== "ACTIVE") {
    redirect("/login?next=/account/security");
  }
  if (!actor.emailVerified) {
    redirect("/verify-email");
  }

  const prisma = getPrismaClient();
  const [accounts, recentEvents] = await Promise.all([
    prisma.account.findMany({
      where: { userId: actor.userId },
      select: { providerId: true },
    }),
    prisma.securityEvent.findMany({
      where: { userId: actor.userId },
      orderBy: { occurredAt: "desc" },
      take: 15,
      select: {
        id: true,
        eventType: true,
        severity: true,
        occurredAt: true,
      },
    }),
  ]);

  const snapshot: SecurityOverviewSnapshot = {
    twoFactorEnabled: actor.twoFactorEnabled,
    mfaEnforced: actor.mfaEnforced,
    sessionMfaVerified: actor.sessionMfaVerifiedAt !== null,
    recentAuthSatisfied: isRecentAuthenticationSatisfied(actor),
    hasPasswordAccount: accounts.some((a) => a.providerId === "credential"),
    recentEvents: recentEvents.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      severity: e.severity,
      occurredAt: e.occurredAt.toISOString(),
    })),
  };

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-3xl">
      <SecurityPanel locale={locale} snapshot={snapshot} />
    </AuthShell>
  );
}

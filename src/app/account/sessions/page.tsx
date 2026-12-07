import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import {
  SessionsPanel,
  type SessionListItem,
} from "@/components/auth/sessions-panel";
import { getServerUiLocale } from "@/lib/i18n/server-locale";
import { resolveAuthenticatedActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";

export const dynamic = "force-dynamic";

export default async function AccountSessionsPage() {
  const [reqHeaders, locale] = await Promise.all([
    headers(),
    getServerUiLocale(),
  ]);

  const actor = await resolveAuthenticatedActor(reqHeaders);
  if (!actor || actor.accountStatus !== "ACTIVE") {
    redirect("/login?next=/account/sessions");
  }
  if (!actor.emailVerified) {
    redirect("/verify-email");
  }

  const prisma = getPrismaClient();
  const now = new Date();
  const rows = await prisma.session.findMany({
    where: {
      userId: actor.userId,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      ipAddress: true,
      userAgent: true,
      createdAt: true,
      expiresAt: true,
      mfaVerifiedAt: true,
    },
  });

  const sessions: readonly SessionListItem[] = rows.map((row) => ({
    id: row.id,
    isCurrent: row.id === actor.sessionId,
    ipAddress: row.ipAddress ?? "Unknown",
    userAgent: row.userAgent ?? "Unknown device",
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    mfaVerified: row.mfaVerifiedAt !== null,
  }));

  return (
    <AuthShell locale={locale} isAuthenticated maxWidthClass="max-w-3xl">
      <SessionsPanel locale={locale} initialSessions={sessions} />
    </AuthShell>
  );
}

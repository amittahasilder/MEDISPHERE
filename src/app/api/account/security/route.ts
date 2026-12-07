import { NextResponse, type NextRequest } from "next/server";
import { RECENT_AUTH_WINDOW_SECONDS } from "@/modules/auth";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getServerEnv, isGoogleOAuthConfigured } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { getEmailDeliveryStatus } from "@/platform/email";
import { toPublicErrorResponse } from "@/platform/errors";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const prisma = getPrismaClient();
    const env = getServerEnv();
    const now = new Date();

    const [activeSessionsCount, linkedProviders, recentEvents] =
      await Promise.all([
        prisma.session.count({
          where: {
            userId: actor.userId,
            revokedAt: null,
            expiresAt: { gt: now },
          },
        }),
        prisma.account.findMany({
          where: { userId: actor.userId },
          select: { providerId: true, createdAt: true },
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
            requestId: true,
          },
        }),
      ]);

    const sessionAgeSeconds = Math.floor(
      (now.getTime() - actor.sessionCreatedAt.getTime()) / 1000,
    );

    return NextResponse.json(
      {
        security: {
          twoFactorEnabled: actor.twoFactorEnabled,
          mfaEnforced: actor.mfaEnforced,
          sessionMfaVerified: actor.sessionMfaVerifiedAt !== null,
          recentAuthSatisfied: sessionAgeSeconds <= RECENT_AUTH_WINDOW_SECONDS,
          activeSessionsCount,
          hasPasswordAccount: linkedProviders.some(
            (a) => a.providerId === "credential",
          ),
          linkedProviders: linkedProviders.map((a) => a.providerId),
          googleOAuthEnabled: isGoogleOAuthConfigured(env),
          emailDelivery: getEmailDeliveryStatus(env),
          recentEvents: recentEvents.map((e) => ({
            id: e.id,
            eventType: e.eventType,
            severity: e.severity,
            occurredAt: e.occurredAt.toISOString(),
          })),
        },
        requestId,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "x-request-id": requestId,
        },
      },
    );
  } catch (error) {
    const { statusCode, body } = toPublicErrorResponse(error, requestId);
    return NextResponse.json(body, {
      status: statusCode,
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "x-request-id": requestId,
      },
    });
  }
}

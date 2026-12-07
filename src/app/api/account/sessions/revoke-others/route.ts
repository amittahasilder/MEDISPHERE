import { NextResponse, type NextRequest } from "next/server";
import {
  extractTrustedClientIp,
  isTrustedRequestOrigin,
  recordAuthSecurityEvent,
} from "@/modules/auth";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import { AuthorizationError, toPublicErrorResponse } from "@/platform/errors";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const clientIp = extractTrustedClientIp(request.headers);

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const actor = await requireVerifiedActiveActor(request.headers);
    const prisma = getPrismaClient();

    const result = await prisma.session.deleteMany({
      where: {
        userId: actor.userId,
        id: { not: actor.sessionId },
      },
    });

    await recordAuthSecurityEvent({
      eventType: "OTHER_SESSIONS_REVOKED",
      severity: "WARNING",
      userId: actor.userId,
      requestId,
      clientIp,
      userAgent: request.headers.get("user-agent") ?? null,
      metadata: { revokedCount: result.count },
      prisma,
    });

    return NextResponse.json(
      {
        revokedCount: result.count,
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

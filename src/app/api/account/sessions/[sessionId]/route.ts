import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  extractTrustedClientIp,
  isTrustedRequestOrigin,
  recordAuthSecurityEvent,
} from "@/modules/auth";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  AuthorizationError,
  NotFoundError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";

export const dynamic = "force-dynamic";

const sessionIdSchema = z.string().uuid("Invalid session identifier.");

export async function DELETE(
  request: NextRequest,
  context: { readonly params: Promise<{ readonly sessionId: string }> },
): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const clientIp = extractTrustedClientIp(request.headers);

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const actor = await requireVerifiedActiveActor(request.headers);
    const { sessionId } = await context.params;

    const parsedId = sessionIdSchema.safeParse(sessionId);
    if (!parsedId.success) {
      throw new ValidationError("Invalid session identifier.");
    }

    const prisma = getPrismaClient();

    // Scoped strictly to actor.userId — cannot revoke another user's session
    const deleted = await prisma.session.deleteMany({
      where: {
        id: parsedId.data,
        userId: actor.userId,
      },
    });

    if (deleted.count === 0) {
      throw new NotFoundError("Active session not found.");
    }

    await recordAuthSecurityEvent({
      eventType: "SESSION_REVOKED",
      severity: "INFO",
      userId: actor.userId,
      targetId: parsedId.data,
      requestId,
      clientIp,
      userAgent: request.headers.get("user-agent") ?? null,
      metadata: { revokedCurrentSession: parsedId.data === actor.sessionId },
      prisma,
    });

    return NextResponse.json(
      {
        revoked: true,
        sessionId: parsedId.data,
        revokedCurrentSession: parsedId.data === actor.sessionId,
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

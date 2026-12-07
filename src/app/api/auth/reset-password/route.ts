import { NextResponse, type NextRequest } from "next/server";
import {
  enforceAuthRateLimit,
  extractTrustedClientIp,
  getAuth,
  isTrustedRequestOrigin,
  resetPasswordRequestSchema,
} from "@/modules/auth";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.auth.reset-password");
  const clientIp = extractTrustedClientIp(request.headers);

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = resetPasswordRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      throw new ValidationError(
        firstIssue?.message ?? "Invalid password reset submission.",
      );
    }

    const prisma = getPrismaClient();
    await enforceAuthRateLimit({
      action: "FORGOT_PASSWORD",
      accountIdentifier: `reset:${parsed.data.token.slice(0, 12)}`,
      clientIp,
      prisma,
    });

    const auth = getAuth();
    const res = await auth.api.resetPassword({
      body: {
        token: parsed.data.token,
        newPassword: parsed.data.newPassword,
      },
      headers: request.headers,
      asResponse: true,
    });

    if (!res.ok) {
      throw new ValidationError(
        "This password reset link is invalid, expired, or has already been used.",
      );
    }

    return NextResponse.json(
      {
        reset: true,
        sessionsRevoked: true,
        message:
          "Your password has been reset and all existing sessions have been signed out.",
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
    logger.warn(
      { requestId, err: sanitizeForLog(error) },
      "Password reset request failed",
    );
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

import { NextResponse, type NextRequest } from "next/server";
import {
  enforceAuthRateLimit,
  extractTrustedClientIp,
  forgotPasswordRequestSchema,
  getAuth,
  isTrustedRequestOrigin,
  recordAuthSecurityEvent,
} from "@/modules/auth";
import { getServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

const GENERIC_RESET_MESSAGE =
  "If an eligible account exists for that email address, a single-use password reset link has been sent.";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.auth.forgot-password");
  const clientIp = extractTrustedClientIp(request.headers);
  const userAgent = request.headers.get("user-agent") ?? null;

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = forgotPasswordRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError("Please provide a valid email address.");
    }

    const { email } = parsed.data;
    const prisma = getPrismaClient();

    await enforceAuthRateLimit({
      action: "FORGOT_PASSWORD",
      accountIdentifier: email,
      clientIp,
      prisma,
    });

    const env = getServerEnv();
    const auth = getAuth();

    const userRecord = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, accountStatus: true },
    });

    if (userRecord && userRecord.accountStatus === "ACTIVE") {
      await auth.api
        .requestPasswordReset({
          body: {
            email,
            redirectTo: `${env.APP_URL.replace(/\/$/, "")}/reset-password`,
          },
          headers: request.headers,
        })
        .catch((err) => {
          logger.warn(
            { requestId, err: sanitizeForLog(err) },
            "Password reset dispatch returned non-fatal error",
          );
        });
    }

    await recordAuthSecurityEvent({
      eventType: "PASSWORD_RESET_REQUESTED",
      severity: "INFO",
      userId: userRecord?.id ?? null,
      requestId,
      clientIp,
      userAgent,
      prisma,
    });

    // Always return identical 202 Accepted response to prevent account enumeration
    return NextResponse.json(
      {
        accepted: true,
        message: GENERIC_RESET_MESSAGE,
        requestId,
      },
      {
        status: 202,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "x-request-id": requestId,
        },
      },
    );
  } catch (error) {
    logger.warn(
      { requestId, err: sanitizeForLog(error) },
      "Forgot-password request rejected",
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

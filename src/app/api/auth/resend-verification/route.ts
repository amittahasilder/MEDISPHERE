import { NextResponse, type NextRequest } from "next/server";
import {
  enforceAuthRateLimit,
  extractTrustedClientIp,
  getAuth,
  isTrustedRequestOrigin,
  recordAuthSecurityEvent,
  resendVerificationRequestSchema,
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

const GENERIC_VERIFICATION_MESSAGE =
  "If an unverified eligible account exists for that email address, a new verification link has been sent.";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.auth.resend-verification");
  const clientIp = extractTrustedClientIp(request.headers);
  const userAgent = request.headers.get("user-agent") ?? null;

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = resendVerificationRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError("Please provide a valid email address.");
    }

    const { email } = parsed.data;
    const prisma = getPrismaClient();

    await enforceAuthRateLimit({
      action: "RESEND_VERIFICATION",
      accountIdentifier: email,
      clientIp,
      prisma,
    });

    const userRecord = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, emailVerified: true, accountStatus: true },
    });

    if (
      userRecord &&
      userRecord.accountStatus === "ACTIVE" &&
      !userRecord.emailVerified
    ) {
      const env = getServerEnv();
      const auth = getAuth();
      await auth.api
        .sendVerificationEmail({
          body: {
            email,
            callbackURL: `${env.APP_URL.replace(/\/$/, "")}/verify-email`,
          },
          headers: request.headers,
        })
        .catch((err) => {
          logger.warn(
            { requestId, err: sanitizeForLog(err) },
            "Verification resend returned non-fatal error",
          );
        });
    }

    await recordAuthSecurityEvent({
      eventType: "EMAIL_VERIFICATION_RESENT",
      severity: "INFO",
      userId: userRecord?.id ?? null,
      requestId,
      clientIp,
      userAgent,
      prisma,
    });

    return NextResponse.json(
      {
        accepted: true,
        message: GENERIC_VERIFICATION_MESSAGE,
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
      "Resend verification request rejected",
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

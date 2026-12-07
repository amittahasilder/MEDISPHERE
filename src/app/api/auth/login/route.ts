import { NextResponse, type NextRequest } from "next/server";
import {
  clearAccountRateLimit,
  enforceAuthRateLimit,
  extractTrustedClientIp,
  getAuth,
  isTrustedRequestOrigin,
  loginRequestSchema,
  recordAuthSecurityEvent,
} from "@/modules/auth";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  AuthenticationError,
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.auth.login");
  const clientIp = extractTrustedClientIp(request.headers);
  const userAgent = request.headers.get("user-agent") ?? null;

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = loginRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError("Invalid email or password format.");
    }

    const { email, password, rememberMe } = parsed.data;
    const prisma = getPrismaClient();

    await enforceAuthRateLimit({
      action: "LOGIN",
      accountIdentifier: email,
      clientIp,
      prisma,
    });

    const userRecord = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: {
        id: true,
        accountStatus: true,
        emailVerified: true,
      },
    });

    if (userRecord && userRecord.accountStatus !== "ACTIVE") {
      await recordAuthSecurityEvent({
        eventType: "LOGIN_FAILED",
        severity: "WARNING",
        userId: userRecord.id,
        requestId,
        clientIp,
        userAgent,
        metadata: { reason: "account_not_active" },
        prisma,
      });
      throw new AuthorizationError(
        "This account is currently suspended or deactivated.",
      );
    }

    const auth = getAuth();
    let authResponse: Response;
    try {
      authResponse = await auth.api.signInEmail({
        body: {
          email,
          password,
          rememberMe,
        },
        headers: request.headers,
        asResponse: true,
      });
    } catch (error) {
      await recordAuthSecurityEvent({
        eventType: "LOGIN_FAILED",
        severity: "WARNING",
        userId: userRecord?.id ?? null,
        requestId,
        clientIp,
        userAgent,
        metadata: { reason: "auth_exception" },
        prisma,
      });
      throw error;
    }

    const responseJson = (await authResponse.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!authResponse.ok) {
      const codeStr = String(responseJson.code ?? "");
      const isUnverified = codeStr === "EMAIL_NOT_VERIFIED";

      await recordAuthSecurityEvent({
        eventType: "LOGIN_FAILED",
        severity: "WARNING",
        userId: userRecord?.id ?? null,
        requestId,
        clientIp,
        userAgent,
        metadata: { reason: isUnverified ? "email_unverified" : "invalid_credentials" },
        prisma,
      });

      if (isUnverified) {
        throw new AuthorizationError(
          "Please verify your email address before signing in.",
        );
      }

      throw new AuthenticationError("Invalid email or password.");
    }

    const requiresTwoFactor = Boolean(responseJson.twoFactorRedirect);
    if (requiresTwoFactor) {
      await recordAuthSecurityEvent({
        eventType: "LOGIN_MFA_CHALLENGE",
        severity: "INFO",
        userId: userRecord?.id ?? null,
        requestId,
        clientIp,
        userAgent,
        prisma,
      });
    } else {
      await clearAccountRateLimit("LOGIN", email, prisma);
      await recordAuthSecurityEvent({
        eventType: "LOGIN_SUCCESS",
        severity: "INFO",
        userId: userRecord?.id ?? null,
        requestId,
        clientIp,
        userAgent,
        prisma,
      });
    }

    const nextResponse = NextResponse.json(
      {
        authenticated: !requiresTwoFactor,
        twoFactorRequired: requiresTwoFactor,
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

    // Forward Better Auth HttpOnly Set-Cookie headers intact
    const setCookies =
      typeof authResponse.headers.getSetCookie === "function"
        ? authResponse.headers.getSetCookie()
        : [];
    for (const cookieHeader of setCookies) {
      nextResponse.headers.append("set-cookie", cookieHeader);
    }

    return nextResponse;
  } catch (error) {
    logger.warn(
      { requestId, err: sanitizeForLog(error) },
      "Login attempt rejected",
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

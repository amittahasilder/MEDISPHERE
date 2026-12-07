import { toNextJsHandler } from "better-auth/next-js";
import { NextResponse, type NextRequest } from "next/server";
import {
  enforceAuthRateLimit,
  extractTrustedClientIp,
  getAuth,
  isTrustedRequestOrigin,
  type AuthRateLimitAction,
} from "@/modules/auth";
import { toPublicErrorResponse } from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

const FORBIDDEN_CLIENT_PRIVILEGE_KEYS = [
  "role",
  "platformRole",
  "platform_role",
  "accountStatus",
  "account_status",
  "isAdmin",
  "admin",
  "mfaEnforced",
  "mfa_enforced",
  "emailVerified",
  "email_verified",
  "verificationStatus",
];

function mapPathToRateLimitAction(pathname: string): AuthRateLimitAction | null {
  if (pathname.endsWith("/sign-up/email")) return "REGISTER";
  if (pathname.endsWith("/sign-in/email")) return "LOGIN";
  if (pathname.endsWith("/request-password-reset")) return "FORGOT_PASSWORD";
  if (pathname.endsWith("/send-verification-email")) return "RESEND_VERIFICATION";
  if (pathname.includes("/email-otp/")) return "OTP_VERIFY";
  if (pathname.includes("/two-factor/verify")) return "MFA_VERIFY";
  return null;
}

export async function GET(request: NextRequest): Promise<Response> {
  const handler = toNextJsHandler(getAuth());
  return handler.GET(request);
}

export async function POST(request: NextRequest): Promise<Response> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.auth.better-auth");

  try {
    // 1. Strict Trusted Origin / CSRF check on all state-changing auth requests
    if (!isTrustedRequestOrigin(request.headers)) {
      return NextResponse.json(
        {
          error: {
            code: "FORBIDDEN",
            message: "Untrusted request origin rejected.",
            requestId,
          },
        },
        {
          status: 403,
          headers: { "Cache-Control": "no-store, max-age=0", "x-request-id": requestId },
        },
      );
    }

    const pathname = request.nextUrl.pathname;
    const contentType = request.headers.get("content-type") ?? "";
    let clonedBodyEmail: string | undefined;

    if (contentType.includes("application/json")) {
      const cloned = request.clone();
      const bodyObj = (await cloned.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;

      if (bodyObj && typeof bodyObj === "object") {
        // 2. Reject client-supplied privilege escalation fields on signup/user mutations
        if (pathname.endsWith("/sign-up/email")) {
          for (const key of FORBIDDEN_CLIENT_PRIVILEGE_KEYS) {
            if (key in bodyObj) {
              return NextResponse.json(
                {
                  error: {
                    code: "VALIDATION_ERROR",
                    message: "Unsupported or privileged fields are not permitted.",
                    requestId,
                  },
                },
                {
                  status: 400,
                  headers: {
                    "Cache-Control": "no-store, max-age=0",
                    "x-request-id": requestId,
                  },
                },
              );
            }
          }
        }

        if (typeof bodyObj.email === "string") {
          clonedBodyEmail = bodyObj.email.trim().toLowerCase();
        }
      }
    }

    // 3. Persistent PostgreSQL rate limiting even on direct Better Auth endpoints
    const rateAction = mapPathToRateLimitAction(pathname);
    if (rateAction) {
      const clientIp = extractTrustedClientIp(request.headers);
      await enforceAuthRateLimit({
        action: rateAction,
        accountIdentifier: clonedBodyEmail ?? null,
        clientIp,
      });
    }

    const handler = toNextJsHandler(getAuth());
    return await handler.POST(request);
  } catch (error) {
    logger.warn(
      { requestId, err: sanitizeForLog(error) },
      "Auth catch-all route rejected or failed",
    );
    const { statusCode, body } = toPublicErrorResponse(error, requestId);
    return NextResponse.json(body, {
      status: statusCode,
      headers: { "Cache-Control": "no-store, max-age=0", "x-request-id": requestId },
    });
  }
}

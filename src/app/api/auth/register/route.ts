import { NextResponse, type NextRequest } from "next/server";
import {
  enforceAuthRateLimit,
  extractTrustedClientIp,
  getAuth,
  isTrustedRequestOrigin,
  recordAuthSecurityEvent,
  registrationRequestSchema,
} from "@/modules/auth";
import { getPrismaClient } from "@/platform/db/prisma";
import { buildSecurityAlertEmail, sendPlatformEmail } from "@/platform/email";
import {
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

const GENERIC_REGISTRATION_MESSAGE =
  "If your registration details are eligible, a verification email has been dispatched.";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.auth.register");
  const clientIp = extractTrustedClientIp(request.headers);
  const userAgent = request.headers.get("user-agent") ?? null;

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = registrationRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      throw new ValidationError(
        firstIssue?.message ?? "Invalid registration details.",
        {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join(".") || "body",
            message: issue.message,
          })),
        },
      );
    }

    const data = parsed.data;
    const prisma = getPrismaClient();

    // Persistent DB rate limit (account email hash + trusted IP)
    await enforceAuthRateLimit({
      action: "REGISTER",
      accountIdentifier: data.email,
      clientIp,
      prisma,
    });

    // Check existing email case-insensitively to prevent account enumeration
    const existingUser = await prisma.user.findFirst({
      where: {
        email: { equals: data.email, mode: "insensitive" },
      },
      select: { id: true, email: true },
    });

    if (existingUser) {
      await recordAuthSecurityEvent({
        eventType: "DUPLICATE_REGISTRATION_ATTEMPT",
        severity: "WARNING",
        userId: existingUser.id,
        requestId,
        clientIp,
        userAgent,
        metadata: { intent: data.intent },
        prisma,
      });

      await sendPlatformEmail(
        buildSecurityAlertEmail({
          to: existingUser.email,
          title: "Registration attempt using your email address",
          summary:
            "Someone attempted to create a new MediSphere account using your email address. Your existing account was not modified. If this was you, sign in or use password recovery.",
        }),
      );

      // Identical HTTP 202 response prevents account enumeration
      return NextResponse.json(
        {
          accepted: true,
          message: GENERIC_REGISTRATION_MESSAGE,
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
    }

    const auth = getAuth();
    const created = await auth.api.signUpEmail({
      body: {
        name: data.name,
        email: data.email,
        password: data.password,
      },
      headers: request.headers,
    });

    const userId = created.user.id;

    // Create identity profile + role-intent application (NEVER verified doctor or admin)
    await prisma.$transaction(async (tx) => {
      await tx.userProfile.create({
        data: {
          userId,
          preferredLocale: data.preferredLocale,
          registrationIntent: data.intent,
          adultConfirmedAt: new Date(),
        },
      });

      if (data.intent === "DOCTOR") {
        await tx.doctorApplication.create({
          data: {
            userId,
            bmdcRegistrationNumber: data.bmdcRegistrationNumber ?? null,
            specialty: data.specialty ?? null,
            verificationStatus: "UNVERIFIED",
          },
        });
      } else if (data.intent === "ORGANIZATION") {
        await tx.organizationOnboardingRequest.create({
          data: {
            applicantUserId: userId,
            organizationName: data.organizationName,
            organizationType: data.organizationType,
            status: "PENDING_VERIFICATION",
          },
        });
      }
    });

    await recordAuthSecurityEvent({
      eventType: "REGISTRATION",
      severity: "INFO",
      userId,
      requestId,
      clientIp,
      userAgent,
      metadata: {
        intent: data.intent,
        emailVerified: false,
      },
      prisma,
    });

    return NextResponse.json(
      {
        accepted: true,
        message: GENERIC_REGISTRATION_MESSAGE,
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
      "Registration request rejected or failed",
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

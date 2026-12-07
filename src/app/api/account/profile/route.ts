import { NextResponse, type NextRequest } from "next/server";
import {
  isTrustedRequestOrigin,
  updateProfileSchema,
} from "@/modules/auth";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const prisma = getPrismaClient();

    const user = await prisma.user.findUnique({
      where: { id: actor.userId },
      select: {
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        twoFactorEnabled: true,
        accountStatus: true,
        platformRole: true,
        mfaEnforced: true,
        createdAt: true,
        profile: {
          select: {
            preferredLocale: true,
            registrationIntent: true,
            phoneNumber: true,
          },
        },
        doctorApplication: {
          select: {
            verificationStatus: true,
            bmdcRegistrationNumber: true,
            specialty: true,
            createdAt: true,
          },
        },
        organizationOnboardingReqs: {
          select: {
            id: true,
            organizationName: true,
            organizationType: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 5,
        },
      },
    });

    return NextResponse.json(
      {
        profile: user,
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

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
  const logger = getLogger("api.account.profile");

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const actor = await requireVerifiedActiveActor(request.headers);
    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = updateProfileSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid profile update payload.",
      );
    }

    const prisma = getPrismaClient();
    const { name, preferredLocale, phoneNumber } = parsed.data;

    await prisma.$transaction(async (tx) => {
      if (name !== undefined) {
        await tx.user.update({
          where: { id: actor.userId },
          data: { name },
        });
      }

      if (preferredLocale !== undefined || phoneNumber !== undefined) {
        await tx.userProfile.upsert({
          where: { userId: actor.userId },
          create: {
            userId: actor.userId,
            preferredLocale: preferredLocale ?? "EN_BD",
            phoneNumber: phoneNumber ?? null,
          },
          update: {
            ...(preferredLocale !== undefined ? { preferredLocale } : {}),
            ...(phoneNumber !== undefined ? { phoneNumber } : {}),
          },
        });
      }
    });

    return NextResponse.json(
      { updated: true, requestId },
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
      "Profile update rejected",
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

import { NextResponse, type NextRequest } from "next/server";
import {
  changePasswordRequestSchema,
  getAuth,
  isTrustedRequestOrigin,
} from "@/modules/auth";
import {
  requireRecentAuthentication,
  requireVerifiedActiveActor,
} from "@/platform/authz/server";
import {
  AuthorizationError,
  toPublicErrorResponse,
  ValidationError,
} from "@/platform/errors";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    if (!isTrustedRequestOrigin(request.headers)) {
      throw new AuthorizationError("Untrusted request origin rejected.");
    }

    const actor = await requireVerifiedActiveActor(request.headers);
    requireRecentAuthentication(actor);

    const rawBody = (await request.json().catch(() => null)) as unknown;
    const parsed = changePasswordRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid password change request.",
      );
    }

    const auth = getAuth();
    const res = await auth.api.changePassword({
      body: {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
        revokeOtherSessions: parsed.data.revokeOtherSessions,
      },
      headers: request.headers,
      asResponse: true,
    });

    if (!res.ok) {
      throw new ValidationError(
        "Current password is incorrect or password change could not be completed.",
      );
    }

    return NextResponse.json(
      {
        changed: true,
        revokedOtherSessions: parsed.data.revokeOtherSessions,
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

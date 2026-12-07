import { NextResponse, type NextRequest } from "next/server";
import {
  requireAuthenticatedActor,
  requirePlatformAdmin,
} from "@/platform/authz/server";
import { toPublicErrorResponse } from "@/platform/errors";

export const dynamic = "force-dynamic";

/**
 * Minimal deny-by-default administrative authorization gate verifying:
 * authenticated active session + verified email + MFA verified on current session + platformRole.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    const actor = await requireAuthenticatedActor(request.headers);
    await requirePlatformAdmin(actor, { requestId });

    return NextResponse.json(
      {
        authorized: true,
        platformRole: actor.platformRole,
        mfaVerified: actor.sessionMfaVerifiedAt !== null,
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

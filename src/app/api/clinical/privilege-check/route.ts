import { NextResponse, type NextRequest } from "next/server";
import {
  requireAuthenticatedActor,
  requireVerifiedDoctorClinicalPrivilege,
} from "@/platform/authz/server";
import { toPublicErrorResponse } from "@/platform/errors";
import { assertFeatureEnabled } from "@/platform/feature-flags";

export const dynamic = "force-dynamic";

/**
 * Minimal deny-by-default future clinical privilege gate verifying:
 * - Unverified doctors (and non-doctors / paid subscribers) are ALWAYS denied (403).
 * - Live medical services remain fail-closed (`LIVE_MEDICAL_SERVICES_ENABLED=false` -> 503).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestId =
    request.headers.get("x-request-id")?.trim() || crypto.randomUUID();

  try {
    const actor = await requireAuthenticatedActor(request.headers);
    requireVerifiedDoctorClinicalPrivilege(actor);
    assertFeatureEnabled("LIVE_MEDICAL_SERVICES");

    return NextResponse.json(
      {
        clinicalAccessGranted: true,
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

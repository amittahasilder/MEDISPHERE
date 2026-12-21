import type { NextRequest } from "next/server";
import { getMyPatientProfile } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { NotFoundError } from "@/platform/errors";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const current = await getMyPatientProfile({ actor, requestId });
    if (!current) {
      throw new NotFoundError(
        "Patient profile has not been created yet for this account.",
      );
    }
    return jsonPrivateNoStore(
      {
        patientId: current.profile.id,
        completion: current.completion,
        requestId,
      },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

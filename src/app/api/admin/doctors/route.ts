import type { NextRequest } from "next/server";
import { listDoctorVerificationQueue } from "@/modules/doctors";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const queue = await listDoctorVerificationQueue({ actor, requestId });
    return jsonNoStore({ ...queue, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

import type { NextRequest } from "next/server";
import {
  getMyDoctorVerificationProfile,
  submitDoctorVerificationApplication,
} from "@/modules/doctors";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const application = await getMyDoctorVerificationProfile({ actor });
    return jsonNoStore({ application, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const application = await submitDoctorVerificationApplication({
      actor,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ application, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

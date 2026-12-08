import type { NextRequest } from "next/server";
import { reviewDoctorApplication } from "@/modules/doctors";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ applicationId: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { applicationId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const application = await reviewDoctorApplication({
      actor,
      applicationId,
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

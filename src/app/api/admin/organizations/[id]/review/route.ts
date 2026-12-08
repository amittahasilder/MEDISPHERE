import type { NextRequest } from "next/server";
import { reviewOrganizationApplication } from "@/modules/organizations";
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
  context: { params: Promise<{ id: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { id: onboardingRequestId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const result = await reviewOrganizationApplication({
      actor,
      onboardingRequestId,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ ...result, correlationRequestId: requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

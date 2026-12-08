import type { NextRequest } from "next/server";
import { updateOrganizationLifecycleStatus } from "@/modules/organizations";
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
    const { id: organizationId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const organization = await updateOrganizationLifecycleStatus({
      actor,
      organizationId,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ organization, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

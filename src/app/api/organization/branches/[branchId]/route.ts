import type { NextRequest } from "next/server";
import { updateOrganizationBranch } from "@/modules/organizations";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ branchId: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { branchId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const body = await readJsonBody(request);
    const branch = await updateOrganizationBranch({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      branchId,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ branch, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

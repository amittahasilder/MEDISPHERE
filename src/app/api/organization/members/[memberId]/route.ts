import type { NextRequest } from "next/server";
import { updateOrganizationMember } from "@/modules/organizations";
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
  context: { params: Promise<{ memberId: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { memberId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const body = await readJsonBody(request);
    const member = await updateOrganizationMember({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      memberId,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ member, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ memberId: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { memberId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const member = await updateOrganizationMember({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      memberId,
      input: { status: "REMOVED" },
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ member, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

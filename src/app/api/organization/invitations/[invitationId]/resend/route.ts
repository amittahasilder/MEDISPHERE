import type { NextRequest } from "next/server";
import { resendOrganizationInvitation } from "@/modules/organizations";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ invitationId: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { invitationId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const result = await resendOrganizationInvitation({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      invitationId,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ invitation: result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

import type { NextRequest } from "next/server";
import {
  createOrganizationInvitation,
  listMyPendingInvitations,
  listOrganizationInvitations,
} from "@/modules/organizations";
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
    const scope = request.nextUrl.searchParams.get("scope");
    if (scope === "mine") {
      const myInvitations = await listMyPendingInvitations({ actor, requestId });
      return jsonNoStore({ invitations: myInvitations, requestId }, 200, requestId);
    }

    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const result = await listOrganizationInvitations({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      requestId,
    });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const body = await readJsonBody(request);
    const invitation = await createOrganizationInvitation({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ invitation, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

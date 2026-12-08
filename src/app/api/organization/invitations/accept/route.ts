import type { NextRequest } from "next/server";
import { acceptOrganizationInvitation } from "@/modules/organizations";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const membership = await acceptOrganizationInvitation({
      actor,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ membership, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

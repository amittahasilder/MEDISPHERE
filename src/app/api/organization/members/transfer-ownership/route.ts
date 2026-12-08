import type { NextRequest } from "next/server";
import { transferOrganizationOwnership } from "@/modules/organizations";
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
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const body = await readJsonBody(request);
    const result = await transferOrganizationOwnership({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

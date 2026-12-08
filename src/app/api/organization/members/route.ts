import type { NextRequest } from "next/server";
import { listOrganizationMembers } from "@/modules/organizations";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const result = await listOrganizationMembers({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      requestId,
    });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

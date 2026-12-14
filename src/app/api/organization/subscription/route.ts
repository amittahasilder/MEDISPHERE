import type { NextRequest } from "next/server";
import { getOrganizationSubscriptionOverview } from "@/modules/billing";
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
    const organizationId =
      request.nextUrl.searchParams.get("organizationId") ?? undefined;
    const overview = await getOrganizationSubscriptionOverview({
      actor,
      ...(organizationId ? { organizationId } : {}),
      requestId,
    });
    return jsonNoStore({ ...overview, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

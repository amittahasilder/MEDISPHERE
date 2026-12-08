import type { NextRequest } from "next/server";
import { listSecurityAuditOverview } from "@/modules/admin";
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
    const overview = await listSecurityAuditOverview({ actor, requestId });
    return jsonNoStore({ ...overview, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

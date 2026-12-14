import type { NextRequest } from "next/server";
import { publishPlanPriceVersion } from "@/modules/subscriptions";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

/**
 * Restricted administrative endpoint to publish an immutable new price version
 * (`FINANCE_ADMIN` / `SUPER_ADMIN` with MFA + recent authentication).
 */
export async function POST(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const price = await publishPlanPriceVersion({
      actor,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ price, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

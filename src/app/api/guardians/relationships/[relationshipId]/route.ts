import type { NextRequest } from "next/server";
import { getGuardianRelationshipStatus } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ relationshipId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { relationshipId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const relationship = await getGuardianRelationshipStatus({
      actor,
      guardianRelationshipId: relationshipId,
      requestId,
    });
    return jsonPrivateNoStore({ relationship, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

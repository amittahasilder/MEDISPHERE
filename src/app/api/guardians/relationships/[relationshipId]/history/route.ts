import type { NextRequest } from "next/server";
import { listGuardianVerificationHistory } from "@/modules/patients";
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
    const history = await listGuardianVerificationHistory({
      actor,
      guardianRelationshipId: relationshipId,
      requestId,
    });
    return jsonPrivateNoStore(
      { relationshipId, history, requestId },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

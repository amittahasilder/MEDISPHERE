import type { NextRequest } from "next/server";
import { listCaregiverRelationshipHistory } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ patientId: string; relationshipId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { patientId, relationshipId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const history = await listCaregiverRelationshipHistory({
      actor,
      relationshipId,
      requestId,
    });
    return jsonPrivateNoStore(
      { patientId, relationshipId, history, requestId },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

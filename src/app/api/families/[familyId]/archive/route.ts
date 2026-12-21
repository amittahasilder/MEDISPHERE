import type { NextRequest } from "next/server";
import {
  archiveFamilyGroup,
  enforcePatientApiRateLimit,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ familyId: string }> },
) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { familyId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "PATIENT_MUTATION",
      actorUserId: actor.userId,
      clientIp,
    });
    const result = await archiveFamilyGroup({
      actor,
      familyGroupId: familyId,
      requestId,
    });
    return jsonPrivateNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

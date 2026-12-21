import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  setPrimaryEmergencyContact,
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
  context: { params: Promise<{ patientId: string; contactId: string }> },
) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { patientId, contactId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "PATIENT_MUTATION",
      actorUserId: actor.userId,
      clientIp,
    });
    const contact = await setPrimaryEmergencyContact({
      actor,
      patientId,
      contactId,
      requestId,
    });
    return jsonPrivateNoStore({ contact, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

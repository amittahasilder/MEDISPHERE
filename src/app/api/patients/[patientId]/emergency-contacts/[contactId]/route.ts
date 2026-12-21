import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  removeEmergencyContact,
  updateEmergencyContact,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function PATCH(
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
    const body = await readJsonBody(request);
    const contact = await updateEmergencyContact({
      actor,
      patientId,
      contactId,
      input: body,
      requestId,
    });
    return jsonPrivateNoStore({ contact, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

export async function DELETE(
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
    const result = await removeEmergencyContact({
      actor,
      patientId,
      contactId,
      requestId,
    });
    return jsonPrivateNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

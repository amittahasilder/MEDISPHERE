import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  getPatientProfileById,
  updatePatientProfile,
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

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ patientId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { patientId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const result = await getPatientProfileById({
      actor,
      patientId,
      requestId,
    });
    return jsonPrivateNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ patientId: string }> },
) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { patientId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "PATIENT_MUTATION",
      actorUserId: actor.userId,
      clientIp,
    });
    const body = await readJsonBody(request);
    const updated = await updatePatientProfile({
      actor,
      patientId,
      input: body,
      requestId,
    });
    return jsonPrivateNoStore({ ...updated, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  evaluateAdulthoodTransitionEligibility,
  getMinorProfileForGuardian,
  updateMinorProfileForGuardian,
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
    const profile = await getMinorProfileForGuardian({
      actor,
      minorPatientId: patientId,
      requestId,
    });
    const adulthoodTransition = await evaluateAdulthoodTransitionEligibility({
      actor,
      minorPatientId: patientId,
      requestId,
    });
    return jsonPrivateNoStore(
      { ...profile, adulthoodTransition, requestId },
      200,
      requestId,
    );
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
      action: "GUARDIAN_MUTATION",
      actorUserId: actor.userId,
      clientIp,
    });
    const body = await readJsonBody(request);
    const updated = await updateMinorProfileForGuardian({
      actor,
      minorPatientId: patientId,
      input: body,
      requestId,
    });
    return jsonPrivateNoStore({ ...updated, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

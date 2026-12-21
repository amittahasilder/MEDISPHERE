import type { NextRequest } from "next/server";
import {
  correctPatientSensitiveIdentity,
  enforcePatientApiRateLimit,
  getMyPatientProfile,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { NotFoundError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "PATIENT_MUTATION",
      actorUserId: actor.userId,
      clientIp,
    });
    const body = await readJsonBody(request);
    const current = await getMyPatientProfile({ actor, requestId });
    if (!current) {
      throw new NotFoundError(
        "Patient profile has not been created yet for this account.",
      );
    }

    const result = await correctPatientSensitiveIdentity({
      actor,
      patientId: current.profile.id,
      input: body,
      requestId,
    });

    return jsonPrivateNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

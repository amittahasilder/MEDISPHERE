import type { NextRequest } from "next/server";
import {
  createAdultPatientProfile,
  enforcePatientApiRateLimit,
  executeWithOptionalIdempotency,
  extractIdempotencyKey,
  getMyPatientProfile,
  updatePatientProfile,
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

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const result = await getMyPatientProfile({ actor, requestId });
    return jsonPrivateNoStore(
      { patient: result, requestId },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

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
    const idempotencyKey = extractIdempotencyKey(request.headers);

    const { data, replayed } = await executeWithOptionalIdempotency({
      scope: "patients:me:create",
      actorUserId: actor.userId,
      idempotencyKey,
      requestId,
      payload: body,
      resourceType: "patient_profile",
      extractResourceId: (res) => res.profile.id,
      execute: () =>
        createAdultPatientProfile({
          actor,
          input: body,
          requestId,
        }),
    });

    return jsonPrivateNoStore(
      { ...data, idempotentReplay: replayed, requestId },
      replayed ? 200 : 201,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

export async function PATCH(request: NextRequest) {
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

    const updated = await updatePatientProfile({
      actor,
      patientId: current.profile.id,
      input: body,
      requestId,
    });

    return jsonPrivateNoStore({ ...updated, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

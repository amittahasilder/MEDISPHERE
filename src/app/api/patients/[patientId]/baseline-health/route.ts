import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  getPatientBaselineHealth,
  upsertPatientBaselineHealth,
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
    const requestedPurpose =
      request.nextUrl.searchParams.get("purpose")?.trim() || undefined;

    const baseline = await getPatientBaselineHealth({
      actor,
      patientId,
      ...(requestedPurpose ? { requestedPurpose } : {}),
      requestId,
    });

    return jsonPrivateNoStore({ baseline, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

export async function PUT(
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

    const baseline = await upsertPatientBaselineHealth({
      actor,
      patientId,
      input: body,
      requestId,
    });

    return jsonPrivateNoStore({ baseline, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

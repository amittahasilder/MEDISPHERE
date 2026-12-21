import type { NextRequest } from "next/server";
import {
  addEmergencyContact,
  enforcePatientApiRateLimit,
  executeWithOptionalIdempotency,
  extractIdempotencyKey,
  listEmergencyContacts,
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
    const contacts = await listEmergencyContacts({
      actor,
      patientId,
      requestId,
    });
    return jsonPrivateNoStore(
      {
        patientId,
        contacts,
        maxContacts: 5,
        requestId,
      },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

export async function POST(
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
    const idempotencyKey = extractIdempotencyKey(request.headers);

    const { data, replayed } = await executeWithOptionalIdempotency({
      scope: `patients:${patientId}:emergency-contacts:create`,
      actorUserId: actor.userId,
      idempotencyKey,
      requestId,
      payload: { patientId, body },
      resourceType: "patient_emergency_contact",
      extractResourceId: (res) => res.id,
      execute: () =>
        addEmergencyContact({
          actor,
          patientId,
          input: body,
          requestId,
        }),
    });

    return jsonPrivateNoStore(
      { contact: data, idempotentReplay: replayed, requestId },
      replayed ? 200 : 201,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  executeWithOptionalIdempotency,
  extractIdempotencyKey,
  inviteCaregiver,
  listCaregiverInvitations,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  parsePaginationParams,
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
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const invitations = await listCaregiverInvitations({
      actor,
      patientId,
      limit,
      offset,
      requestId,
    });
    return jsonPrivateNoStore(
      {
        patientId,
        invitations,
        pagination: { limit, offset, count: invitations.length },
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
      action: "CAREGIVER_INVITE",
      actorUserId: actor.userId,
      clientIp,
    });
    const rawBody = await readJsonBody(request);
    const bodyObj =
      rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
        ? { ...(rawBody as Record<string, unknown>), patientId }
        : { patientId };
    const idempotencyKey = extractIdempotencyKey(request.headers);

    const { data, replayed } = await executeWithOptionalIdempotency({
      scope: `patients:${patientId}:caregivers:invite`,
      actorUserId: actor.userId,
      idempotencyKey,
      requestId,
      payload: bodyObj,
      resourceType: "caregiver_invitation",
      extractResourceId: (res) => res.id,
      execute: () =>
        inviteCaregiver({
          actor,
          input: bodyObj,
          requestId,
        }),
    });

    return jsonPrivateNoStore(
      { invitation: data, idempotentReplay: replayed, requestId },
      replayed ? 200 : 201,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

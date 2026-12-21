import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  authorizePatientSubjectAccess,
  listPatientAccessHistory,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  parsePaginationParams,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ patientId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { patientId } = await context.params;
    if (!z.string().uuid().safeParse(patientId).success) {
      throw new ValidationError("patientId must be a valid UUID.");
    }
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );

    await authorizePatientSubjectAccess({
      actor,
      patientId,
      action: "PATIENT_CONSENT_MANAGE",
      requestId,
    });

    const events = await listPatientAccessHistory({
      patientId,
      actorUserId: actor.userId,
      limit,
      offset,
      requestId,
    });

    return jsonPrivateNoStore(
      {
        patientId,
        events,
        pagination: { limit, offset, count: events.length },
        requestId,
      },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

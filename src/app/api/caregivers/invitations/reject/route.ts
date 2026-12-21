import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  enforcePatientApiRateLimit,
  rejectCaregiverInvitation,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const rejectBodySchema = z.object({ invitationId: z.string().uuid() }).strict();

export async function POST(request: NextRequest) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "CAREGIVER_INVITE",
      actorUserId: actor.userId,
      clientIp,
    });
    const body = await readJsonBody(request);
    const parsed = rejectBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError("invitationId must be a valid UUID.");
    }
    const result = await rejectCaregiverInvitation({
      actor,
      invitationId: parsed.data.invitationId,
      requestId,
    });
    return jsonPrivateNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

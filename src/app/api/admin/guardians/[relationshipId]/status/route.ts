import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  suspendOrRevokeGuardianAuthority,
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

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ relationshipId: string }> },
) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { relationshipId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "ADMIN_GUARDIAN_REVIEW",
      actorUserId: actor.userId,
      clientIp,
    });
    const body = await readJsonBody(request);
    const relationship = await suspendOrRevokeGuardianAuthority({
      actor,
      guardianRelationshipId: relationshipId,
      input: body,
      requestId,
    });
    return jsonPrivateNoStore({ relationship, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

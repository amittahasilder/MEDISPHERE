import type { NextRequest } from "next/server";
import { revokePlatformRoleFromUser } from "@/modules/admin";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ assignmentId: string }> },
) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { assignmentId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const result = await revokePlatformRoleFromUser({
      actor,
      assignmentId,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

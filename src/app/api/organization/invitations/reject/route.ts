import type { NextRequest } from "next/server";
import { z } from "zod";
import { rejectOrganizationInvitation } from "@/modules/organizations";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const rejectPayloadSchema = z.object({
  invitationId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const parsed = rejectPayloadSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError("Valid invitationId UUID is required.");
    }
    const result = await rejectOrganizationInvitation({
      actor,
      invitationId: parsed.data.invitationId,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

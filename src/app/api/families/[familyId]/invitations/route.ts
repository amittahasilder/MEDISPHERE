import type { NextRequest } from "next/server";
import {
  createFamilyInvitation,
  enforcePatientApiRateLimit,
  executeWithOptionalIdempotency,
  extractIdempotencyKey,
  listAuthorizedFamilyInvitations,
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
  context: { params: Promise<{ familyId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { familyId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const all = await listAuthorizedFamilyInvitations({
      actor,
      familyGroupId: familyId,
      requestId,
    });
    const invitations = all.slice(offset, offset + limit);
    return jsonPrivateNoStore(
      {
        familyGroupId: familyId,
        invitations,
        pagination: { limit, offset, total: all.length },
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
  context: { params: Promise<{ familyId: string }> },
) {
  const { requestId, clientIp } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const { familyId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    await enforcePatientApiRateLimit({
      action: "FAMILY_INVITE",
      actorUserId: actor.userId,
      clientIp,
    });
    const rawBody = await readJsonBody(request);
    const bodyObj =
      rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
        ? { ...(rawBody as Record<string, unknown>), familyGroupId: familyId }
        : { familyGroupId: familyId };
    const idempotencyKey = extractIdempotencyKey(request.headers);

    const { data, replayed } = await executeWithOptionalIdempotency({
      scope: `families:${familyId}:invitations:create`,
      actorUserId: actor.userId,
      idempotencyKey,
      requestId,
      payload: bodyObj,
      resourceType: "family_invitation",
      extractResourceId: (res) => res.id,
      execute: () =>
        createFamilyInvitation({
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

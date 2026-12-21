import type { NextRequest } from "next/server";
import {
  enforcePatientApiRateLimit,
  executeWithOptionalIdempotency,
  extractIdempotencyKey,
  listGuardianRelationships,
  requestAdditionalGuardianAuthority,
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

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const minorPatientId =
      request.nextUrl.searchParams.get("minorPatientId")?.trim() || undefined;
    const relationships = await listGuardianRelationships({
      actor,
      ...(minorPatientId ? { minorPatientId } : {}),
      limit,
      offset,
      requestId,
    });
    return jsonPrivateNoStore(
      {
        relationships,
        pagination: { limit, offset, count: relationships.length },
        requestId,
      },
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
      action: "GUARDIAN_MUTATION",
      actorUserId: actor.userId,
      clientIp,
    });
    const body = await readJsonBody(request);
    const idempotencyKey = extractIdempotencyKey(request.headers);

    const { data, replayed } = await executeWithOptionalIdempotency({
      scope: "guardians:relationships:request",
      actorUserId: actor.userId,
      idempotencyKey,
      requestId,
      payload: body,
      resourceType: "guardian_relationship",
      extractResourceId: (res) => res.guardianRelationshipId,
      execute: () =>
        requestAdditionalGuardianAuthority({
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

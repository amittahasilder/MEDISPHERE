import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  enforcePatientApiRateLimit,
  executeWithOptionalIdempotency,
  extractIdempotencyKey,
  grantPatientConsent,
  listPatientConsents,
} from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  parsePaginationParams,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const consentStatusFilterSchema = z.enum(["ACTIVE", "HISTORICAL", "ALL"]);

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
    const rawStatus =
      request.nextUrl.searchParams.get("status")?.trim().toUpperCase() || "ALL";
    const parsedStatus = consentStatusFilterSchema.safeParse(rawStatus);
    if (!parsedStatus.success) {
      throw new ValidationError(
        "status filter must be ACTIVE, HISTORICAL, or ALL.",
      );
    }

    const consents = await listPatientConsents({
      actor,
      patientId,
      statusFilter: parsedStatus.data,
      limit,
      offset,
      requestId,
    });
    return jsonPrivateNoStore(
      {
        patientId,
        statusFilter: parsedStatus.data,
        consents,
        pagination: { limit, offset, count: consents.length },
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
      action: "CONSENT_MUTATION",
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
      scope: `patients:${patientId}:consents:grant`,
      actorUserId: actor.userId,
      idempotencyKey,
      requestId,
      payload: bodyObj,
      resourceType: "patient_consent_grant",
      extractResourceId: (res) => res.id,
      execute: () =>
        grantPatientConsent({
          actor,
          input: bodyObj,
          requestId,
        }),
    });

    return jsonPrivateNoStore(
      { consent: data, idempotentReplay: replayed, requestId },
      replayed ? 200 : 201,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

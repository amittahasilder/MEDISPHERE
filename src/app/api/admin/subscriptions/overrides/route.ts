import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  grantEntitlementOverride,
  revokeEntitlementOverride,
} from "@/modules/subscriptions";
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

const revokeSchema = z
  .object({
    overrideId: z.string().uuid(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const override = await grantEntitlementOverride({
      actor,
      input: body,
      requestId,
    });
    return jsonNoStore({ override, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const parsed = revokeSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const override = await revokeEntitlementOverride({
      actor,
      input: {
        overrideId: parsed.data.overrideId,
        reason: parsed.data.reason,
      },
      requestId,
    });
    return jsonNoStore({ override, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

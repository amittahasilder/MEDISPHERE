import type { NextRequest } from "next/server";
import { z } from "zod";
import { reactivateSubscription } from "@/modules/subscriptions";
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

const reactivateBodySchema = z
  .object({
    category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
    subscriptionId: z.string().uuid(),
    organizationId: z.string().uuid().optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const parsed = reactivateBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }

    const subscription = await reactivateSubscription({
      actor,
      category: parsed.data.category,
      subscriptionId: parsed.data.subscriptionId,
      ...(parsed.data.organizationId
        ? { organizationId: parsed.data.organizationId }
        : {}),
      requestId,
    });
    return jsonNoStore({ subscription, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

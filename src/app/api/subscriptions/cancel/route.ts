import type { NextRequest } from "next/server";
import { cancelSubscription } from "@/modules/subscriptions";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const subscription = await cancelSubscription({
      actor,
      input: body,
      requestId,
    });
    return jsonNoStore({ subscription, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

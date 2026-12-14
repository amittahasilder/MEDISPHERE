import type { NextRequest } from "next/server";
import { listAdminCoupons } from "@/modules/billing";
import { createCoupon } from "@/modules/subscriptions";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const result = await listAdminCoupons({ actor, requestId });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const coupon = await createCoupon({
      actor,
      input: body,
      requestId,
    });
    return jsonNoStore({ coupon, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

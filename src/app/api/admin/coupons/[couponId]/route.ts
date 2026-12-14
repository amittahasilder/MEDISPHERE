import type { NextRequest } from "next/server";
import { z } from "zod";
import { setCouponActiveState } from "@/modules/subscriptions";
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

const toggleCouponBodySchema = z
  .object({
    isActive: z.boolean(),
    reason: z.string().trim().min(5).max(500).optional(),
  })
  .strict();

export async function PATCH(
  request: NextRequest,
  context: { readonly params: Promise<{ readonly couponId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const { couponId } = await context.params;
    const body = await readJsonBody(request);
    const parsed = toggleCouponBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }

    const coupon = await setCouponActiveState({
      actor,
      input: {
        code: decodeURIComponent(couponId),
        isActive: parsed.data.isActive,
        ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
      },
      requestId,
    });
    return jsonNoStore({ coupon, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import { approveAndSettleRefund, rejectRefund } from "@/modules/billing";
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

const reviewRefundSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    note: z.string().trim().min(5).max(500),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export async function POST(
  request: NextRequest,
  context: { readonly params: Promise<{ readonly refundId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const { refundId } = await context.params;
    const body = await readJsonBody(request);
    const parsed = reviewRefundSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }

    if (parsed.data.decision === "REJECT") {
      const refund = await rejectRefund({
        actor,
        input: {
          refundId,
          rejectionReason: parsed.data.note,
        },
        requestId,
      });
      return jsonNoStore({ refund, requestId }, 200, requestId);
    }

    const idempotencyKey =
      request.headers.get("x-idempotency-key")?.trim() ||
      parsed.data.idempotencyKey ||
      `ref_approve_${crypto.randomUUID()}`;

    const settlement = await approveAndSettleRefund({
      actor,
      refundId,
      idempotencyKey,
      requestId,
    });
    return jsonNoStore({ settlement, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

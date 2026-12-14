import type { NextRequest } from "next/server";
import { z } from "zod";
import { listRefundsForOwner, requestRefund } from "@/modules/billing";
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

const categorySchema = z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]);

const refundRequestBodySchema = z
  .object({
    paymentTransactionId: z.string().uuid(),
    amountMinor: z.string().regex(/^[1-9][0-9]*$/),
    reason: z.string().trim().min(5).max(500),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const rawCategory = request.nextUrl.searchParams.get("category") ?? "PATIENT";
    const organizationId =
      request.nextUrl.searchParams.get("organizationId") ?? undefined;
    const parsed = categorySchema.safeParse(rawCategory);
    if (!parsed.success) {
      throw new ValidationError("category must be PATIENT, DOCTOR, or ENTERPRISE.");
    }
    const refunds = await listRefundsForOwner({
      actor,
      category: parsed.data,
      ...(organizationId ? { organizationId } : {}),
      requestId,
    });
    return jsonNoStore({ refunds, requestId }, 200, requestId);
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
    const parsed = refundRequestBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const idempotencyKey =
      request.headers.get("x-idempotency-key")?.trim() ||
      parsed.data.idempotencyKey ||
      `ref_${crypto.randomUUID()}`;

    const refund = await requestRefund({
      actor,
      input: {
        paymentTransactionId: parsed.data.paymentTransactionId,
        amountMinor: parsed.data.amountMinor,
        reason: parsed.data.reason,
        idempotencyKey,
      },
      requestId,
    });
    return jsonNoStore({ refund, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

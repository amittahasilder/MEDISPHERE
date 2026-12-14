import type { NextRequest } from "next/server";
import { z } from "zod";
import { settleSandboxPaymentTransaction } from "@/modules/billing";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  requirePlatformPermission,
  requireVerifiedActiveActor,
} from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

/**
 * Restricted administrative sandbox simulation endpoint.
 * - Requires `FINANCE_OPERATIONS_MANAGE` + MFA + recent authentication.
 * - Fails closed in production or whenever `SANDBOX_PAYMENTS_ENABLED !== true`
 *   or `LIVE_PAYMENTS_ENABLED === true`.
 * - Never exposed to customers.
 */
const adminSandboxSettleSchema = z
  .object({
    paymentTransactionId: z.string().uuid(),
    scenario: z.enum(["SUCCEEDED", "FAILED", "CANCELED", "PENDING"]),
    failureReason: z.string().trim().max(300).optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    await requirePlatformPermission(
      actor,
      PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
      {
        requireRecentAuth: true,
        requestId,
      },
    );

    const body = await readJsonBody(request);
    const parsed = adminSandboxSettleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }

    const idempotencyKey =
      request.headers.get("x-idempotency-key")?.trim() ||
      parsed.data.idempotencyKey ||
      `adm_sbx_${crypto.randomUUID()}`;

    const result = await settleSandboxPaymentTransaction({
      actor,
      input: {
        paymentTransactionId: parsed.data.paymentTransactionId,
        scenario: parsed.data.scenario,
        ...(parsed.data.failureReason
          ? { failureReason: parsed.data.failureReason }
          : {}),
        idempotencyKey,
      },
      requestId,
    });

    return jsonNoStore({ result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

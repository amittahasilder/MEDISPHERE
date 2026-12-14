import type { NextRequest } from "next/server";
import { z } from "zod";
import { createPaymentCheckout } from "@/modules/billing";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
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
 * Creates a server-generated checkout request bound to an `OPEN` invoice.
 * Rejects any client-supplied amount, status, or live provider selection.
 * Never activates a subscription or posts a ledger journal.
 */
const checkoutRequestBodySchema = z
  .object({
    invoiceId: z.string().uuid(),
    category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
    organizationId: z.string().uuid().optional(),
    returnUrl: z.string().url().optional(),
    cancelUrl: z.string().url().optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const parsed = checkoutRequestBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }
    const env = getServerEnv();
    const allowedOrigin = new URL(env.APP_URL).origin;
    for (const candidate of [parsed.data.returnUrl, parsed.data.cancelUrl]) {
      if (candidate && new URL(candidate).origin !== allowedOrigin) {
        throw new ValidationError(
          "Checkout redirect URLs must match the trusted MediSphere application origin.",
        );
      }
    }

    const idempotencyKey =
      request.headers.get("x-idempotency-key")?.trim() ||
      parsed.data.idempotencyKey ||
      `chk_${crypto.randomUUID()}`;

    const checkout = await createPaymentCheckout({
      actor,
      input: {
        invoiceId: parsed.data.invoiceId,
        category: parsed.data.category,
        ...(parsed.data.organizationId
          ? { organizationId: parsed.data.organizationId }
          : {}),
        ...(parsed.data.returnUrl ? { returnUrl: parsed.data.returnUrl } : {}),
        ...(parsed.data.cancelUrl ? { cancelUrl: parsed.data.cancelUrl } : {}),
        idempotencyKey,
      },
      requestId,
    });
    return jsonNoStore({ checkout, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  getBillingCustomerForOwner,
  upsertBillingCustomer,
} from "@/modules/billing";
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
    const billingCustomer = await getBillingCustomerForOwner({
      actor,
      category: parsed.data,
      ...(organizationId ? { organizationId } : {}),
      requestId,
    });
    return jsonNoStore({ billingCustomer, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function PUT(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const billingCustomer = await upsertBillingCustomer({
      actor,
      input: body,
      requestId,
    });
    return jsonNoStore({ billingCustomer, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

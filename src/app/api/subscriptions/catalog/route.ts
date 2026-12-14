import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPublicSubscriptionCatalog } from "@/modules/subscriptions";
import { ValidationError } from "@/platform/errors";
import {
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const categoryQuerySchema = z
  .enum(["PATIENT", "DOCTOR", "ENTERPRISE"])
  .optional();

/**
 * Safe public projection of active MediSphere subscription plans, active
 * development placeholder BDT pricing, and public commercial entitlements.
 */
export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const rawCategory = request.nextUrl.searchParams.get("category") ?? undefined;
    const parsedCategory = categoryQuerySchema.safeParse(rawCategory);
    if (!parsedCategory.success) {
      throw new ValidationError("Invalid subscription category filter.");
    }

    const plans = await getPublicSubscriptionCatalog({
      ...(parsedCategory.data ? { category: parsedCategory.data } : {}),
    });

    return jsonNoStore(
      {
        currency: "BDT",
        pricingStatus: "DEVELOPMENT_PLACEHOLDERS_ONLY",
        plans,
        requestId,
      },
      200,
      requestId,
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

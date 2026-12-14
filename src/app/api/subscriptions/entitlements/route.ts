import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrimaryUsageMetricForCategory } from "@/modules/billing";
import {
  getUsageSummaryForOwner,
  resolveEffectiveEntitlements,
} from "@/modules/subscriptions";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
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

    const [entitlements, usage] = await Promise.all([
      resolveEffectiveEntitlements({
        actor,
        category: parsed.data,
        ...(organizationId ? { organizationId } : {}),
        requestId,
      }),
      getUsageSummaryForOwner({
        actor,
        category: parsed.data,
        ...(organizationId ? { organizationId } : {}),
        metricKey: getPrimaryUsageMetricForCategory(parsed.data),
        requestId,
      }),
    ]);

    return jsonNoStore({ entitlements, usage, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

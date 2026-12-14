import type { NextRequest } from "next/server";
import { z } from "zod";
import { listAdminSubscriptions } from "@/modules/billing";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const categorySchema = z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]).optional();
const statusSchema = z
  .enum(["INCOMPLETE", "TRIALING", "ACTIVE", "PAST_DUE", "EXPIRED", "CANCELED"])
  .optional();

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const rawCat = request.nextUrl.searchParams.get("category") ?? undefined;
    const rawStatus = request.nextUrl.searchParams.get("status") ?? undefined;

    const cat = categorySchema.safeParse(rawCat);
    const st = statusSchema.safeParse(rawStatus);
    if (!cat.success || !st.success) {
      throw new ValidationError("Invalid subscription filter parameters.");
    }

    const result = await listAdminSubscriptions({
      actor,
      ...(cat.data ? { category: cat.data } : {}),
      ...(st.data ? { status: st.data } : {}),
      requestId,
    });
    return jsonNoStore({ ...result, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

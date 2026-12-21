import type { NextRequest } from "next/server";
import { z } from "zod";
import { listGuardianVerificationQueue } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  parsePaginationParams,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const statusQuerySchema = z.enum([
  "PENDING_REVIEW",
  "ADDITIONAL_INFO_REQUIRED",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
  "REVOKED",
  "EXPIRED",
]);

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const rawStatus = request.nextUrl.searchParams.get("status")?.trim();
    let status: z.infer<typeof statusQuerySchema> | undefined;
    if (rawStatus) {
      const parsed = statusQuerySchema.safeParse(rawStatus);
      if (!parsed.success) {
        throw new ValidationError("Invalid guardian verification status filter.");
      }
      status = parsed.data;
    }

    const all = await listGuardianVerificationQueue({
      actor,
      ...(status ? { status } : {}),
      requestId,
    });
    const queue = all.slice(offset, offset + limit);
    return jsonPrivateNoStore(
      {
        queue,
        pagination: { limit, offset, total: all.length },
        requestId,
      },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

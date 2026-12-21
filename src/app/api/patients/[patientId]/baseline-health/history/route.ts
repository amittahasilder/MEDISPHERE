import type { NextRequest } from "next/server";
import { listBaselineHealthHistory } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  parsePaginationParams,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ patientId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { patientId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const all = await listBaselineHealthHistory({
      actor,
      patientId,
      requestId,
    });
    const history = all.slice(offset, offset + limit);
    return jsonPrivateNoStore(
      {
        patientId,
        history,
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

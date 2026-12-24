import type { NextRequest } from "next/server";
import { listAuthorizedFamilyInvitations } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
  parsePaginationParams,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const all = await listAuthorizedFamilyInvitations({ actor, requestId });
    const invitations = all.slice(offset, offset + limit);
    return jsonPrivateNoStore(
      {
        invitations,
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

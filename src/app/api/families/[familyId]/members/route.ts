import type { NextRequest } from "next/server";
import { getAuthorizedFamilyGroup } from "@/modules/patients";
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
  context: { params: Promise<{ familyId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { familyId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const { limit, offset } = parsePaginationParams(
      request.nextUrl.searchParams,
    );
    const group = await getAuthorizedFamilyGroup({
      actor,
      familyGroupId: familyId,
      requestId,
    });
    const members = group.members.slice(offset, offset + limit);
    return jsonPrivateNoStore(
      {
        familyGroupId: familyId,
        members,
        capacity: group.capacity,
        pagination: { limit, offset, total: group.members.length },
        requestId,
      },
      200,
      requestId,
    );
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

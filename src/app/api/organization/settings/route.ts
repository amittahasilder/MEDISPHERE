import type { NextRequest } from "next/server";
import {
  getOrganizationSettingsOverview,
  upsertOrganizationSetting,
} from "@/modules/organizations";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const overview = await getOrganizationSettingsOverview({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      requestId,
    });
    return jsonNoStore({ ...overview, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function PUT(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const orgIdParam = request.nextUrl.searchParams.get("organizationId");
    const body = await readJsonBody(request);
    const setting = await upsertOrganizationSetting({
      actor,
      ...(orgIdParam ? { organizationId: orgIdParam } : {}),
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ setting, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

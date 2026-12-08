import type { NextRequest } from "next/server";
import {
  listMyOrganizationApplications,
  submitOrganizationApplication,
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
    const applications = await listMyOrganizationApplications({ actor });
    return jsonNoStore({ applications, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const { requestId, clientIp, userAgent } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const application = await submitOrganizationApplication({
      actor,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ application, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

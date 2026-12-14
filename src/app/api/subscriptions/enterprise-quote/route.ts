import type { NextRequest } from "next/server";
import {
  listEnterpriseQuotationRequests,
  submitEnterpriseQuotationRequest,
} from "@/modules/billing";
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
    const organizationId =
      request.nextUrl.searchParams.get("organizationId") ?? undefined;
    const quotationRequests = await listEnterpriseQuotationRequests({
      actor,
      scope: "SELF",
      ...(organizationId ? { organizationId } : {}),
      requestId,
    });
    return jsonNoStore({ quotationRequests, requestId }, 200, requestId);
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
    const quotation = await submitEnterpriseQuotationRequest({
      actor,
      input: body,
      requestId,
      clientIp,
      userAgent,
    });
    return jsonNoStore({ quotation, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

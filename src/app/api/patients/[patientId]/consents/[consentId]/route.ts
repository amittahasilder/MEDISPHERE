import type { NextRequest } from "next/server";
import { getPatientConsentById } from "@/modules/patients";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handlePrivateRouteError,
  jsonPrivateNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ patientId: string; consentId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const { patientId, consentId } = await context.params;
    const actor = await requireVerifiedActiveActor(request.headers);
    const consent = await getPatientConsentById({
      actor,
      patientId,
      consentGrantId: consentId,
      requestId,
    });
    return jsonPrivateNoStore({ consent, requestId }, 200, requestId);
  } catch (error) {
    return handlePrivateRouteError(error, requestId);
  }
}

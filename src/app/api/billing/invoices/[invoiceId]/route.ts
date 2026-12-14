import type { NextRequest } from "next/server";
import { getInvoiceDetailForOwner } from "@/modules/billing";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import {
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { readonly params: Promise<{ readonly invoiceId: string }> },
) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const { invoiceId } = await context.params;
    const invoice = await getInvoiceDetailForOwner({
      actor,
      invoiceId,
      requestId,
    });
    return jsonNoStore({ invoice, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

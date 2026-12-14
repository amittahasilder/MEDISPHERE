import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  assertSandboxPaymentsPermitted,
  issueSubscriptionInvoice,
  listInvoicesForOwner,
} from "@/modules/billing";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { getServerEnv } from "@/platform/config/env";
import { ValidationError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const categorySchema = z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]);

const issueInvoiceBodySchema = z
  .object({
    subscriptionId: z.string().uuid(),
    dueDays: z.coerce.number().int().min(0).max(90).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const rawCategory = request.nextUrl.searchParams.get("category") ?? "PATIENT";
    const organizationId =
      request.nextUrl.searchParams.get("organizationId") ?? undefined;
    const parsed = categorySchema.safeParse(rawCategory);
    if (!parsed.success) {
      throw new ValidationError("category must be PATIENT, DOCTOR, or ENTERPRISE.");
    }
    const invoices = await listInvoicesForOwner({
      actor,
      category: parsed.data,
      ...(organizationId ? { organizationId } : {}),
      requestId,
    });
    return jsonNoStore({ invoices, requestId }, 200, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    assertTrustedMutationOrigin(request);
    const actor = await requireVerifiedActiveActor(request.headers);
    const body = await readJsonBody(request);
    const parsed = issueInvoiceBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }

    assertSandboxPaymentsPermitted(getServerEnv());

    const invoice = await issueSubscriptionInvoice({
      actor,
      subscriptionId: parsed.data.subscriptionId,
      environmentMode: "SANDBOX",
      ...(parsed.data.dueDays !== undefined
        ? { dueDays: parsed.data.dueDays }
        : {}),
      ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
      requestId,
    });
    return jsonNoStore({ invoice, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

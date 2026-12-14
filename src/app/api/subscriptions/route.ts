import type { NextRequest } from "next/server";
import { z } from "zod";
import { getPrimaryUsageMetricForCategory } from "@/modules/billing";
import {
  activateFreeSubscription,
  getEffectiveSubscriptionForOwner,
  getUsageSummaryForOwner,
  requestPaidSubscriptionCheckout,
  resolveEffectiveEntitlements,
  startTrialSubscription,
} from "@/modules/subscriptions";
import { requireVerifiedActiveActor } from "@/platform/authz/server";
import { ValidationError } from "@/platform/errors";
import {
  assertTrustedMutationOrigin,
  getRequestMetadata,
  handleRouteError,
  jsonNoStore,
  readJsonBody,
} from "@/platform/http/route-helpers";

export const dynamic = "force-dynamic";

const categoryQuerySchema = z
  .enum(["PATIENT", "DOCTOR", "ENTERPRISE"])
  .optional();

const subscriptionActionSchema = z
  .object({
    action: z.enum(["ACTIVATE_FREE", "START_TRIAL", "REQUEST_PAID"]),
    category: z.enum(["PATIENT", "DOCTOR", "ENTERPRISE"]),
    planCode: z.string().trim().min(2).max(64).optional(),
    billingInterval: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
    organizationId: z.string().uuid().optional(),
    couponCode: z.string().trim().min(2).max(64).optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export async function GET(request: NextRequest) {
  const { requestId } = getRequestMetadata(request);
  try {
    const actor = await requireVerifiedActiveActor(request.headers);
    const rawCategory = request.nextUrl.searchParams.get("category") ?? undefined;
    const organizationId =
      request.nextUrl.searchParams.get("organizationId") ?? undefined;

    const parsedCategory = categoryQuerySchema.safeParse(rawCategory);
    if (!parsedCategory.success) {
      throw new ValidationError("Invalid subscription category filter.");
    }

    if (parsedCategory.data) {
      const [subscription, entitlements, usage] = await Promise.all([
        getEffectiveSubscriptionForOwner({
          actor,
          category: parsedCategory.data,
          ...(organizationId ? { organizationId } : {}),
          requestId,
        }),
        resolveEffectiveEntitlements({
          actor,
          category: parsedCategory.data,
          ...(organizationId ? { organizationId } : {}),
          requestId,
        }),
        getUsageSummaryForOwner({
          actor,
          category: parsedCategory.data,
          ...(organizationId ? { organizationId } : {}),
          metricKey: getPrimaryUsageMetricForCategory(parsedCategory.data),
          requestId,
        }),
      ]);

      return jsonNoStore(
        {
          category: parsedCategory.data,
          subscription,
          entitlements,
          usage,
          requestId,
        },
        200,
        requestId,
      );
    }

    const [
      patientSub,
      patientEnt,
      patientUsage,
      doctorSub,
      doctorEnt,
      doctorUsage,
    ] = await Promise.all([
      getEffectiveSubscriptionForOwner({ actor, category: "PATIENT", requestId }),
      resolveEffectiveEntitlements({ actor, category: "PATIENT", requestId }),
      getUsageSummaryForOwner({
        actor,
        category: "PATIENT",
        metricKey: getPrimaryUsageMetricForCategory("PATIENT"),
        requestId,
      }),
      getEffectiveSubscriptionForOwner({ actor, category: "DOCTOR", requestId }),
      resolveEffectiveEntitlements({ actor, category: "DOCTOR", requestId }),
      getUsageSummaryForOwner({
        actor,
        category: "DOCTOR",
        metricKey: getPrimaryUsageMetricForCategory("DOCTOR"),
        requestId,
      }),
    ]);

    return jsonNoStore(
      {
        patient: {
          subscription: patientSub,
          entitlements: patientEnt,
          usage: patientUsage,
        },
        doctor: {
          subscription: doctorSub,
          entitlements: doctorEnt,
          usage: doctorUsage,
        },
        requestId,
      },
      200,
      requestId,
    );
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
    const parsed = subscriptionActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues.map((i) => i.message).join("; "),
      );
    }

    const data = parsed.data;
    const idempotencyKey =
      request.headers.get("x-idempotency-key")?.trim() ||
      data.idempotencyKey ||
      `sub_${data.action.toLowerCase()}_${crypto.randomUUID()}`;

    if (data.action === "ACTIVATE_FREE") {
      if (data.category === "ENTERPRISE") {
        throw new ValidationError(
          "Enterprise category does not have a free tier; select STARTER, BUSINESS, or request an ENTERPRISE quotation.",
        );
      }
      const subscription = await activateFreeSubscription({
        actor,
        input: {
          category: data.category,
          planCode:
            data.category === "PATIENT" ? "PATIENT_FREE" : "DOCTOR_FREE",
          billingInterval: data.billingInterval,
          idempotencyKey,
        },
        requestId,
      });
      return jsonNoStore({ subscription, requestId }, 201, requestId);
    }

    if (!data.planCode) {
      throw new ValidationError("planCode is required for trial or paid requests.");
    }

    if (data.action === "START_TRIAL") {
      const subscription = await startTrialSubscription({
        actor,
        input: {
          category: data.category,
          planCode: data.planCode,
          billingInterval: data.billingInterval,
          ...(data.organizationId ? { organizationId: data.organizationId } : {}),
          idempotencyKey,
        },
        requestId,
      });
      return jsonNoStore({ subscription, requestId }, 201, requestId);
    }

    const checkoutRequest = await requestPaidSubscriptionCheckout({
      actor,
      input: {
        category: data.category,
        planCode: data.planCode,
        billingInterval: data.billingInterval,
        ...(data.organizationId ? { organizationId: data.organizationId } : {}),
        idempotencyKey,
      },
      requestId,
    });
    return jsonNoStore({ checkoutRequest, requestId }, 201, requestId);
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

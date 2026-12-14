import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./catalog-service";
export * from "./coupon-service";
export * from "./domain/billing-math";
export * from "./domain/catalog";
export * from "./domain/dev-quotas";
export * from "./domain/entitlements";
export * from "./entitlement-service";
export * from "./lifecycle-service";
export * from "./usage-service";

export const SUBSCRIPTIONS_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "subscriptions",
  name: "Subscriptions & Entitlements",
  boundedContext:
    "Centralized three-category subscription catalog (Patient, Doctor, Enterprise), immutable versioned pricing, lifecycle state machine, coupons, usage quotas, and safety-floor entitlements.",
  status: "foundation_boundary",
  ownsTables: [
    "subscription_plans",
    "plan_prices",
    "plan_entitlements",
    "subscriptions",
    "subscription_entitlement_overrides",
    "coupons",
    "coupon_redemptions",
    "usage_meters",
    "usage_records",
  ],
});

import {
  DEV_SUBSCRIPTION_CATALOG,
  type CommercialEntitlementKey,
  type PlanTierCode,
  type SubscriptionCategory,
  type SubscriptionStatus,
} from "./catalog";

/**
 * Safety & lawful access capabilities that MUST ALWAYS remain available
 * regardless of subscription status (including EXPIRED, PAST_DUE, CANCELED, or FREE).
 */
export const ALWAYS_ALLOWED_SAFETY_CAPABILITIES = Object.freeze([
  "SAFETY_EMERGENCY_GUIDANCE",
  "SAFETY_CRITICAL_ALLERGY_AND_DRUG_ALERTS",
  "LAWFUL_OWN_MEDICAL_RECORD_ACCESS",
  "LAWFUL_OWN_MEDICAL_RECORD_EXPORT",
  "ACCOUNT_SECURITY_CONTROLS",
] as const);

export type AlwaysAllowedSafetyCapability =
  (typeof ALWAYS_ALLOWED_SAFETY_CAPABILITIES)[number];

/**
 * Clinical & trust privileges that can NEVER be purchased or granted via any subscription.
 */
export const NON_PURCHASABLE_PRIVILEGES = Object.freeze([
  "DOCTOR_BMDC_VERIFICATION",
  "CLINICAL_PRESCRIBING_AUTHORITY",
  "CLINICAL_DIAGNOSIS_PRIVILEGE",
  "UNAUTHORIZED_PATIENT_RECORD_ACCESS",
  "PLATFORM_ADMIN_PRIVILEGE",
] as const);

export type NonPurchasablePrivilege =
  (typeof NON_PURCHASABLE_PRIVILEGES)[number];

export type CapabilityQuery =
  | CommercialEntitlementKey
  | AlwaysAllowedSafetyCapability
  | NonPurchasablePrivilege;

const ACTIVE_COMMERCIAL_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  "TRIALING",
  "ACTIVE",
]);

const SAFETY_SET: ReadonlySet<string> = new Set(
  ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
);

const NON_PURCHASABLE_SET: ReadonlySet<string> = new Set(
  NON_PURCHASABLE_PRIVILEGES,
);

export interface SubscriptionEntitlementContext {
  readonly category: SubscriptionCategory;
  readonly tier: PlanTierCode;
  readonly status: SubscriptionStatus;
}

export interface CapabilityEvaluationResult {
  readonly allowed: boolean;
  readonly basis:
    | "SAFETY_FLOOR_ALWAYS_ALLOWED"
    | "COMMERCIAL_SUBSCRIPTION"
    | "DENIED_NON_PURCHASABLE_PRIVILEGE"
    | "DENIED_SUBSCRIPTION_INACTIVE_OR_TIER";
}

/**
 * Pure deterministic entitlement evaluator encoding MediSphere's hard business
 * and clinical-safety invariants.
 */
export function evaluateSubscriptionCapability(
  capability: CapabilityQuery,
  subscription: SubscriptionEntitlementContext | null,
): CapabilityEvaluationResult {
  if (SAFETY_SET.has(capability)) {
    return {
      allowed: true,
      basis: "SAFETY_FLOOR_ALWAYS_ALLOWED",
    };
  }

  if (NON_PURCHASABLE_SET.has(capability)) {
    return {
      allowed: false,
      basis: "DENIED_NON_PURCHASABLE_PRIVILEGE",
    };
  }

  if (!subscription || !ACTIVE_COMMERCIAL_STATUSES.has(subscription.status)) {
    return {
      allowed: false,
      basis: "DENIED_SUBSCRIPTION_INACTIVE_OR_TIER",
    };
  }

  const plan = DEV_SUBSCRIPTION_CATALOG.find(
    (entry) =>
      entry.category === subscription.category &&
      entry.tier === subscription.tier,
  );

  const featureDef = plan?.featureDefinitions.find(
    (entry) => entry.featureKey === capability,
  );

  if (featureDef) {
    if (featureDef.requiresContractConfig) {
      return {
        allowed: false,
        basis: "DENIED_SUBSCRIPTION_INACTIVE_OR_TIER",
      };
    }
    if (featureDef.valueType === "BOOLEAN") {
      return {
        allowed: featureDef.boolValue === true,
        basis:
          featureDef.boolValue === true
            ? "COMMERCIAL_SUBSCRIPTION"
            : "DENIED_SUBSCRIPTION_INACTIVE_OR_TIER",
      };
    }
    if (featureDef.valueType === "INTEGER") {
      const hasPositiveLimit = (featureDef.intLimit ?? 0n) > 0n;
      return {
        allowed: hasPositiveLimit,
        basis: hasPositiveLimit
          ? "COMMERCIAL_SUBSCRIPTION"
          : "DENIED_SUBSCRIPTION_INACTIVE_OR_TIER",
      };
    }
    if (featureDef.valueType === "UNLIMITED") {
      return {
        allowed: true,
        basis: "COMMERCIAL_SUBSCRIPTION",
      };
    }
  }

  return {
    allowed: false,
    basis: "DENIED_SUBSCRIPTION_INACTIVE_OR_TIER",
  };
}

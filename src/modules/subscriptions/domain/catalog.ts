import { bdtFromPaisa, type BdtMoney } from "@/platform/money";
import type { OrganizationId, SubscriptionId, UserId } from "@/types/common";

export type SubscriptionCategory = "PATIENT" | "DOCTOR" | "ENTERPRISE";

export type PatientPlanTier = "FREE" | "PLUS" | "PREMIUM_FAMILY";
export type DoctorPlanTier = "FREE" | "PRO" | "ELITE";
export type EnterprisePlanTier = "STARTER" | "BUSINESS" | "ENTERPRISE";

export type PlanTierCode =
  | PatientPlanTier
  | DoctorPlanTier
  | EnterprisePlanTier;

export type BillingInterval = "MONTHLY" | "ANNUAL";

export type SubscriptionOwnerType = "USER" | "ORGANIZATION";

export type SubscriptionStatus =
  | "INCOMPLETE"
  | "TRIALING"
  | "ACTIVE"
  | "PAST_DUE"
  | "CANCELED"
  | "EXPIRED";

export interface SubscriptionOwnerRef {
  readonly ownerType: SubscriptionOwnerType;
  readonly ownerId: UserId | OrganizationId;
}

export interface PlanPriceDefinition {
  readonly interval: BillingInterval;
  readonly amount: BdtMoney;
  /**
   * All initial catalog values are configurable development placeholders,
   * never approved commercial pricing.
   */
  readonly isDevPlaceholderPrice: true;
}

export interface PlanUsageQuotas {
  readonly maxMembers: number | null;
  readonly maxBranches: number | null;
  readonly monthlyNotificationCredits: number | null;
  readonly storageLimitMb: number | null;
}

/**
 * Commercial SaaS capabilities eligible for gating by subscription plans.
 *
 * SECURITY INVARIANT:
 * Professional verification (BMDC), clinical privileges, and unauthorized medical
 * record access are intentionally excluded from this union and can NEVER be granted
 * through any subscription purchase.
 */
export type CommercialEntitlementKey =
  | "PATIENT_FAMILY_WORKSPACE"
  | "PATIENT_PRIORITY_SUPPORT"
  | "PATIENT_ENHANCED_REMINDERS"
  | "DOCTOR_PRACTICE_ANALYTICS"
  | "DOCTOR_MULTI_CHAMBER_SCHEDULING"
  | "DOCTOR_PRIORITY_DIRECTORY_TOOLS"
  | "ORG_MULTI_BRANCH_MANAGEMENT"
  | "ORG_ROLE_BASED_TEAM_WORKSPACES"
  | "ORG_ENTERPRISE_AUDIT_EXPORT"
  | "ORG_DEDICATED_INTEGRATION_QUOTA";

export interface SubscriptionPlanDefinition {
  readonly code: `${SubscriptionCategory}_${PlanTierCode}`;
  readonly category: SubscriptionCategory;
  readonly tier: PlanTierCode;
  readonly displayName: string;
  readonly allowedOwnerTypes: readonly SubscriptionOwnerType[];
  readonly prices: Readonly<Record<BillingInterval, PlanPriceDefinition>>;
  readonly trialEligible: boolean;
  readonly defaultTrialDays: number;
  readonly entitlements: readonly CommercialEntitlementKey[];
  readonly quotas: PlanUsageQuotas;
}

export interface SubscriptionSummary {
  readonly id: SubscriptionId;
  readonly category: SubscriptionCategory;
  readonly tier: PlanTierCode;
  readonly owner: SubscriptionOwnerRef;
  readonly status: SubscriptionStatus;
  readonly interval: BillingInterval;
  readonly cancelAtPeriodEnd: boolean;
}

/**
 * Configurable development catalog for all three independent subscription categories.
 * Initial BDT paisa amounts are development placeholders only and will be persisted
 * and versioned in PostgreSQL in STEP 03+.
 */
export const DEV_SUBSCRIPTION_CATALOG: readonly SubscriptionPlanDefinition[] =
  Object.freeze([
    // --- PATIENT PLANS ---
    {
      code: "PATIENT_FREE",
      category: "PATIENT",
      tier: "FREE",
      displayName: "Patient Free",
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: false,
      defaultTrialDays: 0,
      entitlements: [],
      quotas: {
        maxMembers: 1,
        maxBranches: null,
        monthlyNotificationCredits: 20,
        storageLimitMb: 250,
      },
    },
    {
      code: "PATIENT_PLUS",
      category: "PATIENT",
      tier: "PLUS",
      displayName: "Patient Plus",
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(29_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(299_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "PATIENT_ENHANCED_REMINDERS",
        "PATIENT_PRIORITY_SUPPORT",
      ],
      quotas: {
        maxMembers: 1,
        maxBranches: null,
        monthlyNotificationCredits: 150,
        storageLimitMb: 2_048,
      },
    },
    {
      code: "PATIENT_PREMIUM_FAMILY",
      category: "PATIENT",
      tier: "PREMIUM_FAMILY",
      displayName: "Patient Premium Family",
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(69_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(699_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "PATIENT_FAMILY_WORKSPACE",
        "PATIENT_ENHANCED_REMINDERS",
        "PATIENT_PRIORITY_SUPPORT",
      ],
      quotas: {
        maxMembers: 6,
        maxBranches: null,
        monthlyNotificationCredits: 500,
        storageLimitMb: 10_240,
      },
    },

    // --- DOCTOR PLANS ---
    {
      code: "DOCTOR_FREE",
      category: "DOCTOR",
      tier: "FREE",
      displayName: "Doctor Free",
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: false,
      defaultTrialDays: 0,
      entitlements: [],
      quotas: {
        maxMembers: 1,
        maxBranches: 1,
        monthlyNotificationCredits: 50,
        storageLimitMb: 500,
      },
    },
    {
      code: "DOCTOR_PRO",
      category: "DOCTOR",
      tier: "PRO",
      displayName: "Doctor Pro",
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(149_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(1_499_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "DOCTOR_PRACTICE_ANALYTICS",
        "DOCTOR_MULTI_CHAMBER_SCHEDULING",
      ],
      quotas: {
        maxMembers: 3,
        maxBranches: 3,
        monthlyNotificationCredits: 500,
        storageLimitMb: 5_120,
      },
    },
    {
      code: "DOCTOR_ELITE",
      category: "DOCTOR",
      tier: "ELITE",
      displayName: "Doctor Elite",
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(349_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(3_499_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "DOCTOR_PRACTICE_ANALYTICS",
        "DOCTOR_MULTI_CHAMBER_SCHEDULING",
        "DOCTOR_PRIORITY_DIRECTORY_TOOLS",
      ],
      quotas: {
        maxMembers: 10,
        maxBranches: 10,
        monthlyNotificationCredits: 2_000,
        storageLimitMb: 25_600,
      },
    },

    // --- ENTERPRISE PLANS ---
    {
      code: "ENTERPRISE_STARTER",
      category: "ENTERPRISE",
      tier: "STARTER",
      displayName: "Enterprise Starter",
      allowedOwnerTypes: ["ORGANIZATION"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(499_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(4_999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: ["ORG_ROLE_BASED_TEAM_WORKSPACES"],
      quotas: {
        maxMembers: 15,
        maxBranches: 2,
        monthlyNotificationCredits: 2_500,
        storageLimitMb: 25_600,
      },
    },
    {
      code: "ENTERPRISE_BUSINESS",
      category: "ENTERPRISE",
      tier: "BUSINESS",
      displayName: "Enterprise Business",
      allowedOwnerTypes: ["ORGANIZATION"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(1_499_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(14_999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "ORG_ROLE_BASED_TEAM_WORKSPACES",
        "ORG_MULTI_BRANCH_MANAGEMENT",
        "ORG_ENTERPRISE_AUDIT_EXPORT",
      ],
      quotas: {
        maxMembers: 75,
        maxBranches: 10,
        monthlyNotificationCredits: 15_000,
        storageLimitMb: 102_400,
      },
    },
    {
      code: "ENTERPRISE_ENTERPRISE",
      category: "ENTERPRISE",
      tier: "ENTERPRISE",
      displayName: "Enterprise Custom",
      allowedOwnerTypes: ["ORGANIZATION"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          amount: bdtFromPaisa(3_999_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          amount: bdtFromPaisa(39_999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: false,
      defaultTrialDays: 0,
      entitlements: [
        "ORG_ROLE_BASED_TEAM_WORKSPACES",
        "ORG_MULTI_BRANCH_MANAGEMENT",
        "ORG_ENTERPRISE_AUDIT_EXPORT",
        "ORG_DEDICATED_INTEGRATION_QUOTA",
      ],
      quotas: {
        maxMembers: null,
        maxBranches: null,
        monthlyNotificationCredits: null,
        storageLimitMb: null,
      },
    },
  ]);

export function getPlansByCategory(
  category: SubscriptionCategory,
): readonly SubscriptionPlanDefinition[] {
  return DEV_SUBSCRIPTION_CATALOG.filter((plan) => plan.category === category);
}

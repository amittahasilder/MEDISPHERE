import { bdtFromPaisa, type BdtMoney } from "@/platform/money";
import type { OrganizationId, SubscriptionId, UserId } from "@/types/common";
import { DEV_QUOTA_DEFAULTS } from "./dev-quotas";

export type SubscriptionCategory = "PATIENT" | "DOCTOR" | "ENTERPRISE";

export type PatientPlanTier = "FREE" | "PLUS" | "PREMIUM_FAMILY";
export type DoctorPlanTier = "FREE" | "PRO" | "ELITE";
export type EnterprisePlanTier = "STARTER" | "BUSINESS" | "ENTERPRISE";

export type PlanTierCode =
  | PatientPlanTier
  | DoctorPlanTier
  | EnterprisePlanTier;

export type BillingInterval = "MONTHLY" | "ANNUAL";

export type PricingMode = "FREE" | "FIXED" | "CUSTOM_QUOTE";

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
  readonly pricingMode: PricingMode;
  /**
   * Minor unit BDT (`BigInt`) for `FREE` (`0n`) and `FIXED` (`> 0n`),
   * or strictly `null` when `pricingMode === "CUSTOM_QUOTE"` (never `0n`).
   */
  readonly amount: BdtMoney | null;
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
  readonly monthlyAiUsageCredits: number | null;
  readonly storageLimitMb: number | null;
}

/**
 * Commercial SaaS capabilities eligible for gating by subscription plans.
 *
 * SECURITY INVARIANT:
 * Professional verification (BMDC), clinical privileges, platform admin access,
 * and unauthorized medical record access are intentionally excluded from this union
 * and can NEVER be granted through any subscription purchase.
 */
export type CommercialEntitlementKey =
  | "PATIENT_FAMILY_WORKSPACE"
  | "PATIENT_FAMILY_WELLNESS_TOOLS"
  | "PATIENT_PRIORITY_SUPPORT"
  | "PATIENT_ENHANCED_REMINDERS"
  | "AI_USAGE_QUOTA"
  | "DOCTOR_PRACTICE_ANALYTICS"
  | "DOCTOR_MULTI_CHAMBER_SCHEDULING"
  | "DOCTOR_PRIORITY_DIRECTORY_TOOLS"
  | "ORG_STAFF_SEAT_LIMIT"
  | "ORG_BRANCH_LIMIT"
  | "ORG_ROLE_BASED_TEAM_WORKSPACES"
  | "ORG_MULTI_BRANCH_MANAGEMENT"
  | "ORG_ADVANCED_ANALYTICS"
  | "ORG_PREMIUM_REPORTING"
  | "ORG_CUSTOM_BRANDING"
  | "ORG_INTEGRATION_QUOTA"
  | "ORG_ENTERPRISE_AUDIT_EXPORT"
  | "ORG_DEDICATED_INTEGRATION_QUOTA"
  | "PRIORITY_SUPPORT";

export interface PlanFeatureEntry {
  readonly featureKey: CommercialEntitlementKey;
  readonly valueType: "BOOLEAN" | "INTEGER" | "UNLIMITED";
  readonly boolValue: boolean | null;
  readonly intLimit: bigint | null;
  readonly requiresContractConfig?: boolean;
}

export interface SubscriptionPlanDefinition {
  readonly code: `${SubscriptionCategory}_${PlanTierCode}`;
  readonly category: SubscriptionCategory;
  readonly tier: PlanTierCode;
  readonly displayName: string;
  readonly description: string;
  readonly sortOrder: number;
  readonly allowedOwnerTypes: readonly SubscriptionOwnerType[];
  readonly prices: Readonly<Record<BillingInterval, PlanPriceDefinition>>;
  readonly trialEligible: boolean;
  readonly defaultTrialDays: number;
  readonly entitlements: readonly CommercialEntitlementKey[];
  readonly featureDefinitions: readonly PlanFeatureEntry[];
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
 * Canonical STEP 06 development catalog for all three independent subscription categories.
 *
 * Development Placeholder Schedule (BDT minor units, Annual = 10 monthly payments for 12 months):
 * - PATIENT: FREE = 0, PLUS = 299 BDT/mo (2,990/yr), PREMIUM_FAMILY = 599 BDT/mo (5,990/yr)
 * - DOCTOR:  FREE = 0, PRO  = 999 BDT/mo (9,990/yr), ELITE = 1,999 BDT/mo (19,990/yr)
 * - ENTERPRISE: STARTER = 2,999 BDT/mo (29,990/yr), BUSINESS = 7,999 BDT/mo (79,990/yr),
 *               ENTERPRISE = CUSTOM_QUOTE (amount: null; never treated as zero-cost 0)
 */
export const DEV_SUBSCRIPTION_CATALOG: readonly SubscriptionPlanDefinition[] =
  Object.freeze([
    // --- PATIENT PLANS ---
    {
      code: "PATIENT_FREE",
      category: "PATIENT",
      tier: "FREE",
      displayName: "Patient Free",
      description:
        "Core individual adult patient identity, security controls, and lawful personal health record access.",
      sortOrder: 1,
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FREE",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FREE",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: false,
      defaultTrialDays: 0,
      entitlements: ["AI_USAGE_QUOTA"],
      featureDefinitions: [
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.patientAiMonthly.FREE },
        { featureKey: "PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: false, intLimit: null },
      ],
      quotas: {
        maxMembers: 1,
        maxBranches: null,
        monthlyNotificationCredits: 20,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.patientAiMonthly.FREE),
        storageLimitMb: 250,
      },
    },
    {
      code: "PATIENT_PLUS",
      category: "PATIENT",
      tier: "PLUS",
      displayName: "Patient Plus",
      description:
        "Enhanced appointment reminders, priority patient support, and expanded personal document storage.",
      sortOrder: 2,
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(29_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(299_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "PATIENT_ENHANCED_REMINDERS",
        "PATIENT_PRIORITY_SUPPORT",
        "AI_USAGE_QUOTA",
        "PRIORITY_SUPPORT",
      ],
      featureDefinitions: [
        { featureKey: "PATIENT_ENHANCED_REMINDERS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PATIENT_PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.patientAiMonthly.PLUS },
      ],
      quotas: {
        maxMembers: 1,
        maxBranches: null,
        monthlyNotificationCredits: 150,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.patientAiMonthly.PLUS),
        storageLimitMb: 2_048,
      },
    },
    {
      code: "PATIENT_PREMIUM_FAMILY",
      category: "PATIENT",
      tier: "PREMIUM_FAMILY",
      displayName: "Patient Premium Family",
      description:
        "Adult/guardian-managed family workspace (Kids, Adult & Senior experiences) with shared family wellness tools.",
      sortOrder: 3,
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(59_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(599_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "PATIENT_FAMILY_WORKSPACE",
        "PATIENT_FAMILY_WELLNESS_TOOLS",
        "PATIENT_ENHANCED_REMINDERS",
        "PATIENT_PRIORITY_SUPPORT",
        "AI_USAGE_QUOTA",
        "PRIORITY_SUPPORT",
      ],
      featureDefinitions: [
        { featureKey: "PATIENT_FAMILY_WORKSPACE", valueType: "INTEGER", boolValue: null, intLimit: 6n },
        { featureKey: "PATIENT_FAMILY_WELLNESS_TOOLS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PATIENT_ENHANCED_REMINDERS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PATIENT_PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.patientAiMonthly.PREMIUM_FAMILY },
      ],
      quotas: {
        maxMembers: 6,
        maxBranches: null,
        monthlyNotificationCredits: 500,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.patientAiMonthly.PREMIUM_FAMILY),
        storageLimitMb: 10_240,
      },
    },

    // --- DOCTOR PLANS ---
    {
      code: "DOCTOR_FREE",
      category: "DOCTOR",
      tier: "FREE",
      displayName: "Doctor Free",
      description:
        "Standard clinician account tier for submitting BMDC credential verification without commercial practice tools.",
      sortOrder: 1,
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FREE",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FREE",
          amount: bdtFromPaisa(0n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: false,
      defaultTrialDays: 0,
      entitlements: [],
      featureDefinitions: [
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: 0n },
        { featureKey: "ORG_BRANCH_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: 1n },
      ],
      quotas: {
        maxMembers: 1,
        maxBranches: 1,
        monthlyNotificationCredits: 50,
        monthlyAiUsageCredits: 0,
        storageLimitMb: 500,
      },
    },
    {
      code: "DOCTOR_PRO",
      category: "DOCTOR",
      tier: "PRO",
      displayName: "Doctor Pro",
      description:
        "Commercial practice productivity, multi-chamber scheduling tools, and practice analytics for independent doctors.",
      sortOrder: 2,
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(99_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "DOCTOR_PRACTICE_ANALYTICS",
        "DOCTOR_MULTI_CHAMBER_SCHEDULING",
        "ORG_ADVANCED_ANALYTICS",
        "AI_USAGE_QUOTA",
      ],
      featureDefinitions: [
        { featureKey: "DOCTOR_PRACTICE_ANALYTICS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "DOCTOR_MULTI_CHAMBER_SCHEDULING", valueType: "INTEGER", boolValue: null, intLimit: 3n },
        { featureKey: "ORG_ADVANCED_ANALYTICS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.doctorAiMonthly.PRO },
      ],
      quotas: {
        maxMembers: 3,
        maxBranches: 3,
        monthlyNotificationCredits: 500,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.doctorAiMonthly.PRO),
        storageLimitMb: 5_120,
      },
    },
    {
      code: "DOCTOR_ELITE",
      category: "DOCTOR",
      tier: "ELITE",
      displayName: "Doctor Elite",
      description:
        "Expanded multi-chamber tools, premium practice reporting, priority directory placement, and priority support.",
      sortOrder: 3,
      allowedOwnerTypes: ["USER"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(199_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(1_999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "DOCTOR_PRACTICE_ANALYTICS",
        "DOCTOR_MULTI_CHAMBER_SCHEDULING",
        "DOCTOR_PRIORITY_DIRECTORY_TOOLS",
        "ORG_ADVANCED_ANALYTICS",
        "ORG_PREMIUM_REPORTING",
        "AI_USAGE_QUOTA",
        "PRIORITY_SUPPORT",
      ],
      featureDefinitions: [
        { featureKey: "DOCTOR_PRACTICE_ANALYTICS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "DOCTOR_MULTI_CHAMBER_SCHEDULING", valueType: "INTEGER", boolValue: null, intLimit: 10n },
        { featureKey: "DOCTOR_PRIORITY_DIRECTORY_TOOLS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_ADVANCED_ANALYTICS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_PREMIUM_REPORTING", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.doctorAiMonthly.ELITE },
      ],
      quotas: {
        maxMembers: 10,
        maxBranches: 10,
        monthlyNotificationCredits: 2_000,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.doctorAiMonthly.ELITE),
        storageLimitMb: 25_600,
      },
    },

    // --- ENTERPRISE PLANS ---
    {
      code: "ENTERPRISE_STARTER",
      category: "ENTERPRISE",
      tier: "STARTER",
      displayName: "Enterprise Starter",
      description:
        "Multi-tenant clinic starter workspace with role-based staff teams and dual-branch capacity.",
      sortOrder: 1,
      allowedOwnerTypes: ["ORGANIZATION"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(299_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(2_999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "ORG_ROLE_BASED_TEAM_WORKSPACES",
        "ORG_STAFF_SEAT_LIMIT",
        "ORG_BRANCH_LIMIT",
        "AI_USAGE_QUOTA",
      ],
      featureDefinitions: [
        { featureKey: "ORG_ROLE_BASED_TEAM_WORKSPACES", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_STAFF_SEAT_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.enterpriseStaffSeats.STARTER },
        { featureKey: "ORG_BRANCH_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.enterpriseBranches.STARTER },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.enterpriseDefaultAiMonthly.STARTER },
      ],
      quotas: {
        maxMembers: Number(DEV_QUOTA_DEFAULTS.enterpriseStaffSeats.STARTER),
        maxBranches: Number(DEV_QUOTA_DEFAULTS.enterpriseBranches.STARTER),
        monthlyNotificationCredits: 2_500,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.enterpriseDefaultAiMonthly.STARTER),
        storageLimitMb: 25_600,
      },
    },
    {
      code: "ENTERPRISE_BUSINESS",
      category: "ENTERPRISE",
      tier: "BUSINESS",
      displayName: "Enterprise Business",
      description:
        "Multi-branch hospitals and diagnostic centers with advanced analytics, custom branding, and audit exports.",
      sortOrder: 2,
      allowedOwnerTypes: ["ORGANIZATION"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(799_900n),
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "FIXED",
          amount: bdtFromPaisa(7_999_000n),
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: true,
      defaultTrialDays: 14,
      entitlements: [
        "ORG_ROLE_BASED_TEAM_WORKSPACES",
        "ORG_MULTI_BRANCH_MANAGEMENT",
        "ORG_STAFF_SEAT_LIMIT",
        "ORG_BRANCH_LIMIT",
        "ORG_ADVANCED_ANALYTICS",
        "ORG_PREMIUM_REPORTING",
        "ORG_CUSTOM_BRANDING",
        "ORG_INTEGRATION_QUOTA",
        "ORG_ENTERPRISE_AUDIT_EXPORT",
        "AI_USAGE_QUOTA",
        "PRIORITY_SUPPORT",
      ],
      featureDefinitions: [
        { featureKey: "ORG_ROLE_BASED_TEAM_WORKSPACES", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_MULTI_BRANCH_MANAGEMENT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_STAFF_SEAT_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.enterpriseStaffSeats.BUSINESS },
        { featureKey: "ORG_BRANCH_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.enterpriseBranches.BUSINESS },
        { featureKey: "ORG_ADVANCED_ANALYTICS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_PREMIUM_REPORTING", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_CUSTOM_BRANDING", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_INTEGRATION_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: 5_000n },
        { featureKey: "ORG_ENTERPRISE_AUDIT_EXPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: DEV_QUOTA_DEFAULTS.enterpriseDefaultAiMonthly.BUSINESS },
      ],
      quotas: {
        maxMembers: Number(DEV_QUOTA_DEFAULTS.enterpriseStaffSeats.BUSINESS),
        maxBranches: Number(DEV_QUOTA_DEFAULTS.enterpriseBranches.BUSINESS),
        monthlyNotificationCredits: 15_000,
        monthlyAiUsageCredits: Number(DEV_QUOTA_DEFAULTS.enterpriseDefaultAiMonthly.BUSINESS),
        storageLimitMb: 102_400,
      },
    },
    {
      code: "ENTERPRISE_ENTERPRISE",
      category: "ENTERPRISE",
      tier: "ENTERPRISE",
      displayName: "Enterprise Custom",
      description:
        "Tailored hospital group & institutional agreement via custom quotation (never treated as zero-cost).",
      sortOrder: 3,
      allowedOwnerTypes: ["ORGANIZATION"],
      prices: {
        MONTHLY: {
          interval: "MONTHLY",
          pricingMode: "CUSTOM_QUOTE",
          amount: null,
          isDevPlaceholderPrice: true,
        },
        ANNUAL: {
          interval: "ANNUAL",
          pricingMode: "CUSTOM_QUOTE",
          amount: null,
          isDevPlaceholderPrice: true,
        },
      },
      trialEligible: false,
      defaultTrialDays: 0,
      entitlements: [
        "ORG_ROLE_BASED_TEAM_WORKSPACES",
        "ORG_MULTI_BRANCH_MANAGEMENT",
        "ORG_STAFF_SEAT_LIMIT",
        "ORG_BRANCH_LIMIT",
        "ORG_ADVANCED_ANALYTICS",
        "ORG_PREMIUM_REPORTING",
        "ORG_CUSTOM_BRANDING",
        "ORG_INTEGRATION_QUOTA",
        "ORG_ENTERPRISE_AUDIT_EXPORT",
        "ORG_DEDICATED_INTEGRATION_QUOTA",
        "AI_USAGE_QUOTA",
        "PRIORITY_SUPPORT",
      ],
      featureDefinitions: [
        { featureKey: "ORG_ROLE_BASED_TEAM_WORKSPACES", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_MULTI_BRANCH_MANAGEMENT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_STAFF_SEAT_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: 0n, requiresContractConfig: true },
        { featureKey: "ORG_BRANCH_LIMIT", valueType: "INTEGER", boolValue: null, intLimit: 0n, requiresContractConfig: true },
        { featureKey: "ORG_ADVANCED_ANALYTICS", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_PREMIUM_REPORTING", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_CUSTOM_BRANDING", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_INTEGRATION_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: 0n, requiresContractConfig: true },
        { featureKey: "ORG_ENTERPRISE_AUDIT_EXPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "ORG_DEDICATED_INTEGRATION_QUOTA", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "PRIORITY_SUPPORT", valueType: "BOOLEAN", boolValue: true, intLimit: null },
        { featureKey: "AI_USAGE_QUOTA", valueType: "INTEGER", boolValue: null, intLimit: 0n, requiresContractConfig: true },
      ],
      quotas: {
        maxMembers: null,
        maxBranches: null,
        monthlyNotificationCredits: null,
        monthlyAiUsageCredits: null,
        storageLimitMb: null,
      },
    },
  ]);

export function getPlansByCategory(
  category: SubscriptionCategory,
): readonly SubscriptionPlanDefinition[] {
  return DEV_SUBSCRIPTION_CATALOG.filter((plan) => plan.category === category);
}

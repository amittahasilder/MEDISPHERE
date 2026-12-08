import type {
  EnterprisePlanTier,
  SubscriptionCategory,
} from "@/modules/subscriptions";
import type { OrganizationId, UserId } from "@/types/common";

/**
 * Commercial Entitlement Hook Interface prepared for STEP 06 (TASK 06 & TASK 13).
 *
 * Architectural Separation Invariant:
 * - Commercial entitlements control ONLY quantitative business limits and product
 *   capabilities (staff seat caps, branch caps, AI usage quotas, premium analytics,
 *   custom branding, integrations, priority support).
 * - Commercial entitlements NEVER grant security permissions, platform admin roles,
 *   organization roles, doctor verification, or clinical record access.
 * - Paid subscription enforcement is NOT active in STEP 05; STEP 06 will wire
 *   persistent subscription tables to implement `CommercialEntitlementEvaluator`.
 */

export interface OrganizationEntitlementLimits {
  readonly enterprisePlanId: EnterprisePlanTier;
  readonly enforcementMode: "STEP_05_PREPARED_HOOK" | "STEP_06_ENFORCED";
  readonly maxStaffSeats: number;
  readonly maxBranches: number;
  readonly monthlyAiUsageQuota: number;
  readonly premiumAnalyticsEnabled: boolean;
  readonly organizationBrandingEnabled: boolean;
  readonly integrationAccessEnabled: boolean;
  readonly prioritySupportEnabled: boolean;
}

export interface SeatLimitEvaluation {
  readonly allowed: boolean;
  readonly currentOccupiedSeats: number;
  readonly maxStaffSeats: number;
  readonly remainingSeats: number;
  readonly reason: string;
}

export interface BranchLimitEvaluation {
  readonly allowed: boolean;
  readonly currentActiveBranches: number;
  readonly maxBranches: number;
  readonly remainingBranches: number;
  readonly reason: string;
}

export interface CommercialEntitlementEvaluator {
  getOrganizationEntitlements(
    organizationId: OrganizationId | string,
  ): Promise<OrganizationEntitlementLimits>;
  evaluateStaffSeatCapacity(
    organizationId: OrganizationId | string,
    currentOccupiedSeats: number,
  ): Promise<SeatLimitEvaluation>;
  evaluateBranchCapacity(
    organizationId: OrganizationId | string,
    currentActiveBranches: number,
  ): Promise<BranchLimitEvaluation>;
  /**
   * Explicitly records ownership boundaries across all three independent categories:
   * - PATIENT & DOCTOR subscriptions belong to individual `userId` accounts.
   * - ENTERPRISE subscriptions belong to `organizationId` workspaces.
   */
  resolveSubscriptionOwnerType(
    category: SubscriptionCategory,
  ): "INDIVIDUAL_USER" | "ORGANIZATION_WORKSPACE";
}

export interface IndividualSubscriptionHolder {
  readonly userId: UserId | string;
  readonly patientPlanId: "FREE" | "PLUS" | "PREMIUM_FAMILY";
  readonly doctorPlanId: "FREE" | "PRO" | "ELITE" | null;
}

/**
 * Default STEP 05 development entitlement limits before STEP 06 paid billing.
 * Enforces generous structural sanity limits via the hook interface without
 * blocking valid workflows on unpaid commercial billing.
 */
export const DEFAULT_STEP05_ORGANIZATION_ENTITLEMENTS: OrganizationEntitlementLimits =
  Object.freeze({
    enterprisePlanId: "STARTER",
    enforcementMode: "STEP_05_PREPARED_HOOK",
    maxStaffSeats: 50,
    maxBranches: 10,
    monthlyAiUsageQuota: 0, // Clinical AI disabled by safety gate
    premiumAnalyticsEnabled: false,
    organizationBrandingEnabled: false,
    integrationAccessEnabled: false,
    prioritySupportEnabled: false,
  });

export function createPreparedEntitlementEvaluator(
  overrides: Partial<OrganizationEntitlementLimits> = {},
): CommercialEntitlementEvaluator {
  const limits: OrganizationEntitlementLimits = Object.freeze({
    ...DEFAULT_STEP05_ORGANIZATION_ENTITLEMENTS,
    ...overrides,
  });

  return {
    async getOrganizationEntitlements(
      _organizationId: OrganizationId | string,
    ): Promise<OrganizationEntitlementLimits> {
      void _organizationId;
      return limits;
    },

    async evaluateStaffSeatCapacity(
      _organizationId: OrganizationId | string,
      currentOccupiedSeats: number,
    ): Promise<SeatLimitEvaluation> {
      void _organizationId;
      const allowed = currentOccupiedSeats < limits.maxStaffSeats;
      return Object.freeze({
        allowed,
        currentOccupiedSeats,
        maxStaffSeats: limits.maxStaffSeats,
        remainingSeats: Math.max(0, limits.maxStaffSeats - currentOccupiedSeats),
        reason: allowed
          ? "Within prepared organization staff seat allowance."
          : `Organization staff seat limit (${limits.maxStaffSeats}) reached.`,
      });
    },

    async evaluateBranchCapacity(
      _organizationId: OrganizationId | string,
      currentActiveBranches: number,
    ): Promise<BranchLimitEvaluation> {
      void _organizationId;
      const allowed = currentActiveBranches < limits.maxBranches;
      return Object.freeze({
        allowed,
        currentActiveBranches,
        maxBranches: limits.maxBranches,
        remainingBranches: Math.max(0, limits.maxBranches - currentActiveBranches),
        reason: allowed
          ? "Within prepared organization branch allowance."
          : `Organization branch limit (${limits.maxBranches}) reached.`,
      });
    },

    resolveSubscriptionOwnerType(
      category: SubscriptionCategory,
    ): "INDIVIDUAL_USER" | "ORGANIZATION_WORKSPACE" {
      return category === "ENTERPRISE"
        ? "ORGANIZATION_WORKSPACE"
        : "INDIVIDUAL_USER";
    },
  };
}

export const defaultEntitlementEvaluator: CommercialEntitlementEvaluator =
  createPreparedEntitlementEvaluator();

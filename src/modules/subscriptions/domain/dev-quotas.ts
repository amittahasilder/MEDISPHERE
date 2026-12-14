/**
 * MediSphere Configurable Development-Only Subscription Quotas (STEP 06C).
 *
 * IMPORTANT:
 * - These values serve strictly as configurable development defaults seeded into
 *   PostgreSQL `plan_entitlements` via `seedSubscriptionCatalog`. Business services
 *   always resolve active entitlements from database rows (`plan_entitlements` +
 *   authorized `subscription_entitlement_overrides`), NEVER hardcoded tier branches.
 * - Reconciles STEP 06A draft catalog placeholders to approved STEP 06C dev limits:
 *   - Patient AI requests / month: FREE = 10, PLUS = 100, PREMIUM_FAMILY = 500
 *   - Doctor AI Copilot requests / month: FREE = 0, PRO = 100, ELITE = 500
 *   - Enterprise staff seats: STARTER = 5, BUSINESS = 25, ENTERPRISE = contract-configurable
 *   - Enterprise branches: STARTER = 1, BUSINESS = 5, ENTERPRISE = contract-configurable
 * - AI quotas track commercial entitlement capacity only; actual AI features remain
 *   explicitly disabled behind `CLINICAL_AI_ENABLED=false` until later approved steps.
 * - Custom Enterprise plan (`ENTERPRISE_ENTERPRISE`) limits require explicit
 *   authorized configuration (`requiresContractConfig: true`) and never treat
 *   missing or null limits as unlimited access.
 */

function parseOptionalDevQuotaOverride(
  envKey: string,
  fallback: bigint,
): bigint {
  const raw =
    typeof process !== "undefined" && process.env
      ? process.env[envKey]?.trim()
      : undefined;
  if (!raw || !/^\d+$/.test(raw)) {
    return fallback;
  }
  const parsed = BigInt(raw);
  return parsed >= 0n ? parsed : fallback;
}

export interface DevQuotaSchedule {
  readonly patientAiMonthly: {
    readonly FREE: bigint;
    readonly PLUS: bigint;
    readonly PREMIUM_FAMILY: bigint;
  };
  readonly doctorAiMonthly: {
    readonly FREE: bigint;
    readonly PRO: bigint;
    readonly ELITE: bigint;
  };
  readonly enterpriseStaffSeats: {
    readonly STARTER: bigint;
    readonly BUSINESS: bigint;
  };
  readonly enterpriseBranches: {
    readonly STARTER: bigint;
    readonly BUSINESS: bigint;
  };
  readonly enterpriseDefaultAiMonthly: {
    readonly STARTER: bigint;
    readonly BUSINESS: bigint;
  };
}

export function getConfigurableDevQuotas(): DevQuotaSchedule {
  return Object.freeze({
    patientAiMonthly: Object.freeze({
      FREE: parseOptionalDevQuotaOverride("MEDISPHERE_DEV_QUOTA_PATIENT_FREE_AI", 10n),
      PLUS: parseOptionalDevQuotaOverride("MEDISPHERE_DEV_QUOTA_PATIENT_PLUS_AI", 100n),
      PREMIUM_FAMILY: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_PATIENT_FAMILY_AI",
        500n,
      ),
    }),
    doctorAiMonthly: Object.freeze({
      FREE: parseOptionalDevQuotaOverride("MEDISPHERE_DEV_QUOTA_DOCTOR_FREE_AI", 0n),
      PRO: parseOptionalDevQuotaOverride("MEDISPHERE_DEV_QUOTA_DOCTOR_PRO_AI", 100n),
      ELITE: parseOptionalDevQuotaOverride("MEDISPHERE_DEV_QUOTA_DOCTOR_ELITE_AI", 500n),
    }),
    enterpriseStaffSeats: Object.freeze({
      STARTER: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_ENT_STARTER_SEATS",
        5n,
      ),
      BUSINESS: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_ENT_BUSINESS_SEATS",
        25n,
      ),
    }),
    enterpriseBranches: Object.freeze({
      STARTER: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_ENT_STARTER_BRANCHES",
        1n,
      ),
      BUSINESS: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_ENT_BUSINESS_BRANCHES",
        5n,
      ),
    }),
    enterpriseDefaultAiMonthly: Object.freeze({
      STARTER: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_ENT_STARTER_AI",
        500n,
      ),
      BUSINESS: parseOptionalDevQuotaOverride(
        "MEDISPHERE_DEV_QUOTA_ENT_BUSINESS_AI",
        2_500n,
      ),
    }),
  });
}

export const DEV_QUOTA_DEFAULTS: DevQuotaSchedule = getConfigurableDevQuotas();

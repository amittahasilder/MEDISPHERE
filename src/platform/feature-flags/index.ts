import "server-only";
import { getServerEnv, type ServerEnv } from "@/platform/config/env";
import { FeatureDisabledError } from "@/platform/errors";

export type SafetyFeatureKey =
  | "CLINICAL_AI"
  | "LIVE_MEDICAL_SERVICES"
  | "LIVE_PAYMENTS"
  | "BKASH_LIVE"
  | "SSLCOMMERZ_LIVE";

/**
 * Dual-key compliance & release gates enforced in source code.
 * Sensitive capabilities cannot be activated by an environment variable alone
 * until their corresponding regulatory, safety, and integration gates are cleared.
 */
export interface PlatformReleaseGates {
  readonly clinicalAiApproved: boolean;
  readonly liveMedicalServicesApproved: boolean;
  readonly livePaymentsApproved: boolean;
  readonly bkashIntegrationCertified: boolean;
  readonly sslcommerzIntegrationCertified: boolean;
}

export const DEFAULT_PLATFORM_RELEASE_GATES: PlatformReleaseGates =
  Object.freeze({
    clinicalAiApproved: false,
    liveMedicalServicesApproved: false,
    livePaymentsApproved: false,
    bkashIntegrationCertified: false,
    sslcommerzIntegrationCertified: false,
  });

export interface FeatureFlagStatus {
  readonly key: SafetyFeatureKey;
  readonly enabled: boolean;
  readonly envRequested: boolean;
  readonly releaseGateApproved: boolean;
  readonly lockReason: string;
}

const FEATURE_LOCK_REASONS: Readonly<Record<SafetyFeatureKey, string>> =
  Object.freeze({
    CLINICAL_AI:
      "Disabled until clinical safety validation, regulatory review, and human-in-the-loop governance are approved.",
    LIVE_MEDICAL_SERVICES:
      "Disabled until clinician BMDC verification workflows, consent controls, and clinical governance are complete.",
    LIVE_PAYMENTS:
      "Disabled until verified merchant credentials, authorization, and integration tests pass.",
    BKASH_LIVE:
      "Disabled until LIVE_PAYMENTS is approved and bKash merchant credentials & sandbox tests are certified.",
    SSLCOMMERZ_LIVE:
      "Disabled until LIVE_PAYMENTS is approved and SSLCOMMERZ store credentials & IPN validation tests are certified.",
  });

/**
 * Evaluates a platform safety feature flag with strict fail-closed semantics.
 * Returns false for any unapproved, unset, or unrecognized flag.
 */
export function evaluateFeatureFlag(
  key: SafetyFeatureKey,
  env: ServerEnv = getServerEnv(),
  gates: PlatformReleaseGates = DEFAULT_PLATFORM_RELEASE_GATES,
): FeatureFlagStatus {
  switch (key) {
    case "CLINICAL_AI": {
      const envRequested = env.CLINICAL_AI_ENABLED === true;
      const releaseGateApproved = gates.clinicalAiApproved === true;
      return {
        key,
        enabled: envRequested && releaseGateApproved,
        envRequested,
        releaseGateApproved,
        lockReason: FEATURE_LOCK_REASONS[key],
      };
    }

    case "LIVE_MEDICAL_SERVICES": {
      const envRequested = env.LIVE_MEDICAL_SERVICES_ENABLED === true;
      const releaseGateApproved = gates.liveMedicalServicesApproved === true;
      return {
        key,
        enabled: envRequested && releaseGateApproved,
        envRequested,
        releaseGateApproved,
        lockReason: FEATURE_LOCK_REASONS[key],
      };
    }

    case "LIVE_PAYMENTS": {
      const envRequested = env.LIVE_PAYMENTS_ENABLED === true;
      const releaseGateApproved = gates.livePaymentsApproved === true;
      return {
        key,
        enabled: envRequested && releaseGateApproved,
        envRequested,
        releaseGateApproved,
        lockReason: FEATURE_LOCK_REASONS[key],
      };
    }

    case "BKASH_LIVE": {
      const livePayments = evaluateFeatureFlag("LIVE_PAYMENTS", env, gates);
      const envRequested = env.BKASH_LIVE_ENABLED === true;
      const releaseGateApproved =
        livePayments.releaseGateApproved &&
        gates.bkashIntegrationCertified === true;
      return {
        key,
        enabled: livePayments.enabled && envRequested && releaseGateApproved,
        envRequested,
        releaseGateApproved,
        lockReason: FEATURE_LOCK_REASONS[key],
      };
    }

    case "SSLCOMMERZ_LIVE": {
      const livePayments = evaluateFeatureFlag("LIVE_PAYMENTS", env, gates);
      const envRequested = env.SSLCOMMERZ_LIVE_ENABLED === true;
      const releaseGateApproved =
        livePayments.releaseGateApproved &&
        gates.sslcommerzIntegrationCertified === true;
      return {
        key,
        enabled: livePayments.enabled && envRequested && releaseGateApproved,
        envRequested,
        releaseGateApproved,
        lockReason: FEATURE_LOCK_REASONS[key],
      };
    }

    default: {
      // Exhaustive fail-closed fallback for defensive runtime safety
      return {
        key: key as SafetyFeatureKey,
        enabled: false,
        envRequested: false,
        releaseGateApproved: false,
        lockReason: "Unknown feature flag — denied by fail-closed default.",
      };
    }
  }
}

export function isFeatureEnabled(
  key: SafetyFeatureKey,
  env: ServerEnv = getServerEnv(),
  gates: PlatformReleaseGates = DEFAULT_PLATFORM_RELEASE_GATES,
): boolean {
  return evaluateFeatureFlag(key, env, gates).enabled;
}

export function assertFeatureEnabled(
  key: SafetyFeatureKey,
  env: ServerEnv = getServerEnv(),
  gates: PlatformReleaseGates = DEFAULT_PLATFORM_RELEASE_GATES,
): void {
  if (!isFeatureEnabled(key, env, gates)) {
    throw new FeatureDisabledError(key);
  }
}

export interface SafetyFlagSnapshot {
  readonly clinicalAiEnabled: boolean;
  readonly liveMedicalServicesEnabled: boolean;
  readonly livePaymentsEnabled: boolean;
  readonly bkashLiveEnabled: boolean;
  readonly sslcommerzLiveEnabled: boolean;
}

export function getSafetyFlagSnapshot(
  env: ServerEnv = getServerEnv(),
  gates: PlatformReleaseGates = DEFAULT_PLATFORM_RELEASE_GATES,
): SafetyFlagSnapshot {
  return Object.freeze({
    clinicalAiEnabled: isFeatureEnabled("CLINICAL_AI", env, gates),
    liveMedicalServicesEnabled: isFeatureEnabled(
      "LIVE_MEDICAL_SERVICES",
      env,
      gates,
    ),
    livePaymentsEnabled: isFeatureEnabled("LIVE_PAYMENTS", env, gates),
    bkashLiveEnabled: isFeatureEnabled("BKASH_LIVE", env, gates),
    sslcommerzLiveEnabled: isFeatureEnabled("SSLCOMMERZ_LIVE", env, gates),
  });
}

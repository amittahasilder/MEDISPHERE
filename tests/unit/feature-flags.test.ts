import { describe, expect, it } from "vitest";
import { parseServerEnv } from "@/platform/config/env";
import { FeatureDisabledError } from "@/platform/errors";
import {
  assertFeatureEnabled,
  DEFAULT_PLATFORM_RELEASE_GATES,
  evaluateFeatureFlag,
  getSafetyFlagSnapshot,
  isFeatureEnabled,
  type SafetyFeatureKey,
} from "@/platform/feature-flags";

describe("Fail-closed feature flags", () => {
  it("keeps clinical AI, live medical services, and live payments disabled by default", () => {
    const env = parseServerEnv({});
    const snapshot = getSafetyFlagSnapshot(env);

    expect(snapshot).toEqual({
      clinicalAiEnabled: false,
      liveMedicalServicesEnabled: false,
      livePaymentsEnabled: false,
      bkashLiveEnabled: false,
      sslcommerzLiveEnabled: false,
    });
  });

  it("enforces dual-key release gates so env flags alone cannot enable locked capabilities", () => {
    const env = parseServerEnv({
      CLINICAL_AI_ENABLED: "true",
      LIVE_MEDICAL_SERVICES_ENABLED: "true",
      LIVE_PAYMENTS_ENABLED: "true",
      BKASH_LIVE_ENABLED: "true",
      DATABASE_URL:
        "postgresql://medisphere_app:local@127.0.0.1:5432/medisphere_dev",
      BKASH_BASE_URL: "https://sandbox.example.invalid",
      BKASH_APP_KEY: "test_key",
      BKASH_APP_SECRET: "test_secret",
      BKASH_USERNAME: "test_user",
      BKASH_PASSWORD: "test_password",
      BKASH_WEBHOOK_SECRET: "test_webhook_secret",
    });

    expect(DEFAULT_PLATFORM_RELEASE_GATES.clinicalAiApproved).toBe(false);
    expect(DEFAULT_PLATFORM_RELEASE_GATES.liveMedicalServicesApproved).toBe(
      false,
    );
    expect(DEFAULT_PLATFORM_RELEASE_GATES.livePaymentsApproved).toBe(false);

    expect(isFeatureEnabled("CLINICAL_AI", env)).toBe(false);
    expect(isFeatureEnabled("LIVE_MEDICAL_SERVICES", env)).toBe(false);
    expect(isFeatureEnabled("LIVE_PAYMENTS", env)).toBe(false);
    expect(isFeatureEnabled("BKASH_LIVE", env)).toBe(false);

    const status = evaluateFeatureFlag("CLINICAL_AI", env);
    expect(status.envRequested).toBe(true);
    expect(status.releaseGateApproved).toBe(false);
    expect(status.enabled).toBe(false);
  });

  it("throws FeatureDisabledError when asserting a disabled capability", () => {
    const env = parseServerEnv({});
    expect(() => assertFeatureEnabled("CLINICAL_AI", env)).toThrow(
      FeatureDisabledError,
    );
    expect(() => assertFeatureEnabled("LIVE_PAYMENTS", env)).toThrow(
      FeatureDisabledError,
    );
  });

  it("only enables a gated feature when both env and release gate are explicitly approved", () => {
    const env = parseServerEnv({
      CLINICAL_AI_ENABLED: "true",
    });

    const approvedGates = {
      ...DEFAULT_PLATFORM_RELEASE_GATES,
      clinicalAiApproved: true,
    };

    expect(isFeatureEnabled("CLINICAL_AI", env, approvedGates)).toBe(true);
    expect(isFeatureEnabled("LIVE_PAYMENTS", env, approvedGates)).toBe(false);
    expect(() =>
      assertFeatureEnabled("CLINICAL_AI", env, approvedGates),
    ).not.toThrow();
  });

  it("fails closed on unrecognized feature flag keys", () => {
    const env = parseServerEnv({});
    const unknownKey = "UNREGISTERED_FLAG" as SafetyFeatureKey;
    expect(isFeatureEnabled(unknownKey, env)).toBe(false);
  });
});

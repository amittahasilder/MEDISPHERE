import { describe, expect, it } from "vitest";
import {
  EnvValidationError,
  hasMigrationCredentialsInRuntime,
  isDatabaseConfigured,
  parseServerEnv,
} from "@/platform/config/env";
import { parsePublicEnv } from "@/platform/config/public-env";

describe("Environment validation", () => {
  it("applies safe defaults, pool/timeout bounds, and keeps all safety kill switches disabled", () => {
    const env = parseServerEnv({});

    expect(env.NODE_ENV).toBe("development");
    expect(env.APP_ENV).toBe("development");
    expect(env.APP_NAME).toBe("MediSphere");
    expect(env.APP_TIMEZONE).toBe("Asia/Dhaka");
    expect(env.APP_DEFAULT_CURRENCY).toBe("BDT");
    expect(env.DATABASE_URL).toBeUndefined();
    expect(env.DIRECT_DATABASE_URL).toBeUndefined();
    expect(env.SHADOW_DATABASE_URL).toBeUndefined();
    expect(env.TEST_DATABASE_URL).toBeUndefined();
    expect(isDatabaseConfigured(env)).toBe(false);
    expect(hasMigrationCredentialsInRuntime(env)).toBe(false);

    expect(env.DB_POOL_MAX).toBe(10);
    expect(env.DB_CONNECT_TIMEOUT_MS).toBe(5_000);
    expect(env.DB_STATEMENT_TIMEOUT_MS).toBe(10_000);
    expect(env.DB_IDLE_TIMEOUT_MS).toBe(30_000);

    expect(env.CLINICAL_AI_ENABLED).toBe(false);
    expect(env.LIVE_MEDICAL_SERVICES_ENABLED).toBe(false);
    expect(env.LIVE_PAYMENTS_ENABLED).toBe(false);
    expect(env.BKASH_LIVE_ENABLED).toBe(false);
    expect(env.SSLCOMMERZ_LIVE_ENABLED).toBe(false);
  });

  it("accepts separated runtime, migration, shadow, and test PostgreSQL URLs", () => {
    const env = parseServerEnv({
      DATABASE_URL:
        "postgresql://medisphere_dev_app:runtime_pass@127.0.0.1:5432/medisphere_dev",
      DIRECT_DATABASE_URL:
        "postgresql://medisphere_dev_migrator:migrator_pass@127.0.0.1:5432/medisphere_dev",
      SHADOW_DATABASE_URL:
        "postgresql://medisphere_dev_migrator:migrator_pass@127.0.0.1:5432/medisphere_shadow",
      TEST_DATABASE_URL:
        "postgresql://medisphere_test_app:test_pass@127.0.0.1:5432/medisphere_test",
      DB_POOL_MAX: "8",
      DB_CONNECT_TIMEOUT_MS: "4000",
      DB_STATEMENT_TIMEOUT_MS: "9000",
      AUTH_SECRET: "a".repeat(32),
    });

    expect(isDatabaseConfigured(env)).toBe(true);
    expect(hasMigrationCredentialsInRuntime(env)).toBe(true);
    expect(env.DB_POOL_MAX).toBe(8);
    expect(env.DB_CONNECT_TIMEOUT_MS).toBe(4_000);
    expect(env.DB_STATEMENT_TIMEOUT_MS).toBe(9_000);
  });

  it("rejects reusing DIRECT_DATABASE_URL or SHADOW_DATABASE_URL as runtime DATABASE_URL", () => {
    const sameUrl =
      "postgresql://medisphere_dev_migrator:pass@127.0.0.1:5432/medisphere_dev";
    expect(() =>
      parseServerEnv({
        DATABASE_URL: sameUrl,
        DIRECT_DATABASE_URL: sameUrl,
      }),
    ).toThrow(EnvValidationError);

    expect(() =>
      parseServerEnv({
        DIRECT_DATABASE_URL: sameUrl,
        SHADOW_DATABASE_URL: sameUrl,
      }),
    ).toThrow(EnvValidationError);
  });

  it("rejects out-of-range connection pool or timeout values", () => {
    expect(() => parseServerEnv({ DB_POOL_MAX: "0" })).toThrow(
      EnvValidationError,
    );
    expect(() => parseServerEnv({ DB_POOL_MAX: "500" })).toThrow(
      EnvValidationError,
    );
    expect(() => parseServerEnv({ DB_CONNECT_TIMEOUT_MS: "100" })).toThrow(
      EnvValidationError,
    );
    expect(() => parseServerEnv({ DB_STATEMENT_TIMEOUT_MS: "abc" })).toThrow(
      EnvValidationError,
    );
  });

  it("rejects non-PostgreSQL DATABASE_URL values", () => {
    expect(() =>
      parseServerEnv({
        DATABASE_URL: "mysql://user:pass@localhost:3306/db",
      }),
    ).toThrow(EnvValidationError);
  });

  it("rejects short AUTH_SECRET values without echoing the raw secret", () => {
    const rawSecret = "super_short_secret_123";
    let caught: unknown;
    try {
      parseServerEnv({ AUTH_SECRET: rawSecret });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    expect((caught as Error).message).not.toContain(rawSecret);
  });

  it("rejects ambiguous boolean strings for safety flags", () => {
    expect(() =>
      parseServerEnv({ CLINICAL_AI_ENABLED: "yes" }),
    ).toThrow(EnvValidationError);
    expect(() =>
      parseServerEnv({ LIVE_PAYMENTS_ENABLED: "1" }),
    ).toThrow(EnvValidationError);
  });

  it("blocks enabling live bKash or SSLCOMMERZ without master flag and complete credentials", () => {
    expect(() =>
      parseServerEnv({
        BKASH_LIVE_ENABLED: "true",
      }),
    ).toThrow(EnvValidationError);

    expect(() =>
      parseServerEnv({
        LIVE_PAYMENTS_ENABLED: "true",
        SSLCOMMERZ_LIVE_ENABLED: "true",
        DATABASE_URL:
          "postgresql://medisphere_dev_app:local@127.0.0.1:5432/medisphere_dev",
      }),
    ).toThrow(EnvValidationError);

    expect(() =>
      parseServerEnv({
        LIVE_PAYMENTS_ENABLED: "true",
        DATABASE_URL:
          "postgresql://medisphere_dev_app:local@127.0.0.1:5432/medisphere_dev",
      }),
    ).toThrow(EnvValidationError);
  });

  it("validates public client-safe environment configuration", () => {
    const pub = parsePublicEnv({});
    expect(pub.NEXT_PUBLIC_APP_NAME).toBe("MediSphere");
    expect(pub.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");

    expect(() =>
      parsePublicEnv({ NEXT_PUBLIC_APP_URL: "not-a-valid-url" }),
    ).toThrow();
  });
});

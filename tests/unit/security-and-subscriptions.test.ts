import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
  DEV_SUBSCRIPTION_CATALOG,
  evaluateSubscriptionCapability,
  getPlansByCategory,
  NON_PURCHASABLE_PRIVILEGES,
} from "@/modules/subscriptions";
import { AppError, toPublicErrorResponse } from "@/platform/errors";
import { createLogger, sanitizeForLog } from "@/platform/logging";

describe("Security foundation & subscription safety invariants", () => {
  it("redacts secrets and healthcare PHI in structured JSON logs", () => {
    const chunks: string[] = [];
    const memoryStream = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(String(chunk));
        callback();
      },
    });

    const logger = createLogger({
      level: "info",
      destination: memoryStream,
    });

    logger.info(
      {
        password: "plaintext-password",
        authorization: "Bearer secret-jwt-token",
        nid: "1990123456789",
        diagnosis: "Synthetic test diagnosis",
        safeField: "visible-context",
      },
      "Audit test log",
    );

    const output = chunks.join("");
    expect(output).toContain("visible-context");
    expect(output).not.toContain("plaintext-password");
    expect(output).not.toContain("secret-jwt-token");
    expect(output).not.toContain("1990123456789");
    expect(output).not.toContain("Synthetic test diagnosis");
  });

  it("scrubs database connection URIs and Bearer tokens during log sanitization", () => {
    const sanitized = sanitizeForLog({
      message:
        "Failed connecting to postgresql://user:topsecret@127.0.0.1:5432/medisphere with Bearer abc.def.ghi",
      patientName: "Synthetic Patient",
    }) as Record<string, unknown>;

    expect(sanitized.patientName).toBe("[REDACTED]");
    expect(String(sanitized.message)).not.toContain("topsecret");
    expect(String(sanitized.message)).not.toContain("abc.def.ghi");
    expect(String(sanitized.message)).toContain("[REDACTED_CONNECTION_URI]");
  });

  it("sanitizes unknown errors while preserving safe public AppError envelopes", () => {
    const unexpected = toPublicErrorResponse(
      new Error("ECONNREFUSED postgresql://secret:pass@127.0.0.1:5432"),
      "req-1",
    );
    expect(unexpected.statusCode).toBe(500);
    expect(unexpected.body.error.code).toBe("INTERNAL_ERROR");
    expect(unexpected.body.error.message).not.toContain("postgresql://");

    const known = toPublicErrorResponse(
      new AppError({
        code: "FORBIDDEN",
        statusCode: 403,
        publicMessage: "Access denied.",
        internalMessage: "Internal policy detail",
      }),
      "req-2",
    );
    expect(known.statusCode).toBe(403);
    expect(known.body.error.message).toBe("Access denied.");
  });

  it("preserves all three subscription categories with exact tiers and dev placeholder pricing", () => {
    expect(getPlansByCategory("PATIENT").map((p) => p.tier)).toEqual([
      "FREE",
      "PLUS",
      "PREMIUM_FAMILY",
    ]);
    expect(getPlansByCategory("DOCTOR").map((p) => p.tier)).toEqual([
      "FREE",
      "PRO",
      "ELITE",
    ]);
    expect(getPlansByCategory("ENTERPRISE").map((p) => p.tier)).toEqual([
      "STARTER",
      "BUSINESS",
      "ENTERPRISE",
    ]);

    for (const plan of DEV_SUBSCRIPTION_CATALOG) {
      expect(plan.prices.MONTHLY.isDevPlaceholderPrice).toBe(true);
      expect(plan.prices.ANNUAL.isDevPlaceholderPrice).toBe(true);
    }
  });

  it("never blocks essential safety features or lawful record access when subscriptions expire", () => {
    for (const capability of ALWAYS_ALLOWED_SAFETY_CAPABILITIES) {
      const expiredResult = evaluateSubscriptionCapability(capability, {
        category: "PATIENT",
        tier: "PREMIUM_FAMILY",
        status: "EXPIRED",
      });
      const nullResult = evaluateSubscriptionCapability(capability, null);

      expect(expiredResult.allowed).toBe(true);
      expect(expiredResult.basis).toBe("SAFETY_FLOOR_ALWAYS_ALLOWED");
      expect(nullResult.allowed).toBe(true);
    }
  });

  it("never grants clinical permissions, doctor verification, or unauthorized access via subscriptions", () => {
    for (const privilege of NON_PURCHASABLE_PRIVILEGES) {
      const doctorEliteResult = evaluateSubscriptionCapability(privilege, {
        category: "DOCTOR",
        tier: "ELITE",
        status: "ACTIVE",
      });
      const enterpriseResult = evaluateSubscriptionCapability(privilege, {
        category: "ENTERPRISE",
        tier: "ENTERPRISE",
        status: "ACTIVE",
      });

      expect(doctorEliteResult.allowed).toBe(false);
      expect(doctorEliteResult.basis).toBe("DENIED_NON_PURCHASABLE_PRIVILEGE");
      expect(enterpriseResult.allowed).toBe(false);
    }
  });
});

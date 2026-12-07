import { describe, expect, it } from "vitest";
import { getAuthDictionary, normalizeUiLocale } from "@/lib/i18n/auth-messages";
import { sanitizeRedirectPath } from "@/lib/redirects";
import {
  evaluatePasswordStrength,
  extractTrustedClientIp,
  isTrustedRequestOrigin,
  registrationRequestSchema,
} from "@/modules/auth";
import {
  EnvValidationError,
  isGoogleOAuthConfigured,
  parseServerEnv,
} from "@/platform/config/env";
import { getEmailDeliveryStatus } from "@/platform/email";

describe("Authentication security foundation (unit)", () => {
  it("prevents open redirects via strict same-origin relative path allowlist", () => {
    expect(sanitizeRedirectPath("/account")).toBe("/account");
    expect(sanitizeRedirectPath("/account/security?tab=mfa")).toBe(
      "/account/security?tab=mfa",
    );
    expect(sanitizeRedirectPath("/login")).toBe("/login");

    // Malicious / disallowed redirects must fall back safely
    expect(sanitizeRedirectPath("//evil.example/phish")).toBe("/account");
    expect(sanitizeRedirectPath("https://evil.example/account")).toBe("/account");
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/account");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/account");
    expect(sanitizeRedirectPath("/api/auth/sign-out")).toBe("/account");
    expect(sanitizeRedirectPath("/unknown-external-path")).toBe("/account");
  });

  it("rejects untrusted cross-site Origin and Referer headers", () => {
    const env = parseServerEnv({
      APP_URL: "http://localhost:3000",
      TRUSTED_ORIGINS: "http://localhost:3000",
    });

    expect(
      isTrustedRequestOrigin(
        new Headers({ origin: "http://localhost:3000" }),
        env,
      ),
    ).toBe(true);

    expect(
      isTrustedRequestOrigin(
        new Headers({ origin: "https://attacker.example" }),
        env,
      ),
    ).toBe(false);

    expect(
      isTrustedRequestOrigin(
        new Headers({ referer: "https://attacker.example/csrf" }),
        env,
      ),
    ).toBe(false);

    expect(
      isTrustedRequestOrigin(
        new Headers({ "sec-fetch-site": "cross-site" }),
        env,
      ),
    ).toBe(false);
  });

  it("ignores spoofable X-Forwarded-For unless TRUST_PROXY_HEADERS=true", () => {
    const defaultEnv = parseServerEnv({});
    const spoofedHeaders = new Headers({
      "x-forwarded-for": "203.0.113.50",
      "x-real-ip": "203.0.113.51",
    });

    expect(extractTrustedClientIp(spoofedHeaders, defaultEnv)).toBe(
      "untrusted-direct-client",
    );

    const trustedProxyEnv = parseServerEnv({ TRUST_PROXY_HEADERS: "true" });
    expect(extractTrustedClientIp(spoofedHeaders, trustedProxyEnv)).toBe(
      "203.0.113.50",
    );
  });

  it("enforces strong password rules, adult confirmation, and rejects client-supplied privileged fields", () => {
    expect(evaluatePasswordStrength("weak").valid).toBe(false);
    expect(evaluatePasswordStrength("alllowercase123!").valid).toBe(false);
    expect(evaluatePasswordStrength("NoDigitsHere!Aa").valid).toBe(false);
    expect(evaluatePasswordStrength("MediSphere#2026").valid).toBe(true);

    // Rejects independent child registration (isAdultConfirmed: false)
    const childAttempt = registrationRequestSchema.safeParse({
      intent: "PATIENT",
      name: "Synthetic Minor",
      email: "minor@synthetic.medisphere.test",
      password: "MediSphere#2026",
      isAdultConfirmed: false,
    });
    expect(childAttempt.success).toBe(false);

    // Rejects client-supplied platformRole / isAdmin escalation fields
    const escalationAttempt = registrationRequestSchema.safeParse({
      intent: "PATIENT",
      name: "Escalation Test",
      email: "escalate@synthetic.medisphere.test",
      password: "MediSphere#2026",
      isAdultConfirmed: true,
      platformRole: "PLATFORM_ADMIN",
      isAdmin: true,
    });
    expect(escalationAttempt.success).toBe(false);

    // Accepts valid doctor applicant & organization onboarding payloads
    expect(
      registrationRequestSchema.safeParse({
        intent: "DOCTOR",
        name: "Dr. Synthetic Applicant",
        email: "doctor@synthetic.medisphere.test",
        password: "MediSphere#2026",
        isAdultConfirmed: true,
        bmdcRegistrationNumber: "A-99999",
        specialty: "Internal Medicine",
      }).success,
    ).toBe(true);

    expect(
      registrationRequestSchema.safeParse({
        intent: "ORGANIZATION",
        name: "Clinic Applicant",
        email: "org@synthetic.medisphere.test",
        password: "MediSphere#2026",
        isAdultConfirmed: true,
        organizationName: "Dhaka Synthetic Clinic",
        organizationType: "CLINIC",
      }).success,
    ).toBe(true);
  });

  it("keeps Google OAuth and live SMTP email delivery fail-closed when unconfigured", () => {
    const defaultEnv = parseServerEnv({ NODE_ENV: "development" });
    expect(isGoogleOAuthConfigured(defaultEnv)).toBe(false);
    expect(getEmailDeliveryStatus(defaultEnv).mode).toBe("unconfigured");
    expect(getEmailDeliveryStatus(defaultEnv).liveDeliveryEnabled).toBe(false);

    const localTestEnv = parseServerEnv({
      NODE_ENV: "development",
      EMAIL_PROVIDER: "local_test",
    });
    expect(getEmailDeliveryStatus(localTestEnv).mode).toBe("local_test");
    expect(getEmailDeliveryStatus(localTestEnv).liveDeliveryEnabled).toBe(false);

    // Enabling Google OAuth without credentials must fail validation
    expect(() => parseServerEnv({ GOOGLE_OAUTH_ENABLED: "true" })).toThrow(
      EnvValidationError,
    );

    // Enabling live email without SMTP host/from must fail validation
    expect(() =>
      parseServerEnv({
        EMAIL_LIVE_DELIVERY_ENABLED: "true",
        EMAIL_PROVIDER: "smtp",
      }),
    ).toThrow(EnvValidationError);

    // Blocking local_test email in production
    expect(() =>
      parseServerEnv({
        APP_ENV: "production",
        EMAIL_PROVIDER: "local_test",
      }),
    ).toThrow(EnvValidationError);
  });

  it("provides complete English and Bengali authentication localization dictionaries", () => {
    expect(normalizeUiLocale("bn")).toBe("bn");
    expect(normalizeUiLocale("BN_BD")).toBe("bn");
    expect(normalizeUiLocale("en")).toBe("en");

    const en = getAuthDictionary("en");
    const bn = getAuthDictionary("bn");
    expect(en.loginTitle).toBeTruthy();
    expect(bn.loginTitle).toContain("MediSphere");
    expect(bn.switchLanguageLabel).toBe("English");
    expect(en.switchLanguageLabel).toBe("বাংলা");
  });
});

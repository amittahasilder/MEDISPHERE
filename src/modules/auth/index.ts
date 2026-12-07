import type { ModuleBoundaryDescriptor } from "@/types/common";

export type AuthProviderKind = "EMAIL_PASSWORD" | "PHONE_OTP" | "MFA_TOTP";

export const AUTH_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "auth",
  name: "Authentication & Sessions",
  boundedContext:
    "Self-hosted authentication, revocable PostgreSQL-backed sessions, MFA/2FA, password/OTP verification, and security events.",
  status: "foundation_boundary",
  ownsTables: [
    "sessions",
    "accounts",
    "verifications",
    "mfa_factors",
    "security_events",
  ],
});

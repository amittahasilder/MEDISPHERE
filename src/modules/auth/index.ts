import type { ModuleBoundaryDescriptor } from "@/types/common";

export * from "./rate-limit";
export * from "./redirects";
export * from "./security-audit";
export * from "./server";
export * from "./validation";

export type AuthProviderKind = "EMAIL_PASSWORD" | "GOOGLE_OAUTH" | "MFA_TOTP" | "EMAIL_OTP";

export const AUTH_MODULE: ModuleBoundaryDescriptor = Object.freeze({
  id: "auth",
  name: "Authentication & Sessions",
  boundedContext:
    "Self-hosted Better Auth 1.7.30 authentication, revocable PostgreSQL-backed sessions, TOTP MFA & recovery codes, email OTP, conditional Google OAuth, persistent DB rate limiting, and immutable security events.",
  status: "foundation_boundary",
  ownsTables: [
    "users",
    "sessions",
    "accounts",
    "verifications",
    "two_factors",
    "rate_limits",
    "auth_rate_limit_buckets",
    "security_events",
  ],
});

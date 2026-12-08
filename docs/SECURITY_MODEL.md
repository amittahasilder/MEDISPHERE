# MediSphere Security & Clinical Safety Model

## 1. Core Security Principles

1. **Defense-in-Depth:** Network boundaries (`src/proxy.ts`), application services (`src/platform/authz`), and database Row-Level Security (`medisphere_app` with `NOBYPASSRLS`) independently enforce isolation.
2. **Fail-Closed by Default:** Ambiguous configuration, missing credentials, unrecognized flags, or unapproved release gates always deny execution.
3. **Privilege Separation:** Commercial billing/subscription tiers are strictly isolated from clinical verification (BMDC), care relationships, consent grants, and platform administration.
4. **Safety & Lawful Access Immunity:** Essential patient safety capabilities and lawful self-access/export of personal medical records can never be gated behind paid plans or blocked on subscription expiration.
5. **Synthetic Data Only:** No real patient data, real prescriptions, or live medical services exist or are permitted until clinical safety and regulatory milestones are cleared.

---

## 2. Implemented STEP 02 Security Controls

### Server-Only & Validated Configuration
- `src/platform/config/env.ts` imports `server-only`, guaranteeing Next.js fails the build if any client component attempts to import server configuration.
- `src/platform/config/public-env.ts` strictly limits client-accessible variables to `NEXT_PUBLIC_APP_NAME` and `NEXT_PUBLIC_APP_URL`.
- ESLint (`eslint.config.mjs`) blocks `src/components/**` and `public-env.ts` from importing server configuration or database modules.
- `EnvValidationError` reports only offending key paths and rule descriptions—never raw secret values.

### Dual-Key Fail-Closed Feature Kill Switches
- `src/platform/feature-flags/index.ts` enforces **two independent gates**:
  1. Environment flag (`CLINICAL_AI_ENABLED`, `LIVE_MEDICAL_SERVICES_ENABLED`, `LIVE_PAYMENTS_ENABLED`, `BKASH_LIVE_ENABLED`, `SSLCOMMERZ_LIVE_ENABLED`), all strictly defaulting to `false` (ambiguous values such as `"1"` or `"yes"` fail validation).
  2. Source-code `DEFAULT_PLATFORM_RELEASE_GATES` (`false` across all clinical and live payment capabilities).
- Flipping an environment variable alone cannot activate clinical AI, live care, or live bKash/SSLCOMMERZ payments.

### HTTP Security Headers & Network Boundary
Configured in `next.config.ts` (`poweredByHeader: false`) and `src/proxy.ts`:
- `Content-Security-Policy` (strict directives; production drops `'unsafe-eval'` and `ws:` and enforces `upgrade-insecure-requests`; per-request nonce CSP hardening planned prior to production launch)
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`
- `Strict-Transport-Security` (enabled in production only)
- `x-request-id` correlation header and `Cache-Control: no-store, max-age=0` on `/api/*`

### Centralized Error Sanitization
- `src/platform/errors/index.ts` normalizes all exceptions into `{ error: { code, message, requestId } }`.
- Unexpected or infrastructure errors always return HTTP `500` with a generic message—never exposing stack traces, SQL errors, connection URIs, or secrets.

### Privacy-Conscious Structured Logging
- `src/platform/logging/index.ts` configures `pino` with explicit redaction rules for credentials (`password`, `token`, `authorization`, `cookie`, `DATABASE_URL`, `AUTH_SECRET`, gateway secrets) and healthcare PII/PHI (`nid`, `phone`, `email`, `dateOfBirth`, `diagnosis`, `prescription`, `clinicalNotes`, `medicalHistory`, `patientName`, `bmdcNumber`).
- `sanitizeForLog()` additionally scrubs embedded database connection URIs and Bearer tokens inside arbitrary strings and `Error` messages.

### Secret & Repository Hygiene
- `.gitignore` excludes `.env`, `.env.*` (except `.env.example`), `.next/`, `src/generated/`, logs, and test reports from the first commit onward (verified via `git check-ignore` on `.env.local`, `.env.prisma`, and `.env.test.local`).
- Local PostgreSQL 19 provisioning (`scripts/db/provision-local.mjs`) prompts interactively with zero echo, never prints or stores administrator credentials, enforces `scram-sha-256` with cryptographically random passwords, revokes `PUBLIC` privileges on MediSphere databases only, and separates `.env.local` (runtime `medisphere_dev_app`, DML-only, `NOBYPASSRLS`), `.env.prisma` (migration `medisphere_dev_migrator` + `medisphere_shadow`), and `.env.test.local` (`medisphere_test_app` / `medisphere_test_migrator`).

### Multi-Tenant Database Isolation (STEP 03 Foundation)
- `src/platform/db/tenant-context.ts` validates server-derived authenticated actor context via Zod (`actorUserId` UUID, `organizationId` UUID, non-`ANONYMOUS` scope, `requestId`) before opening a Prisma transaction, rejecting invalid/missing context with `AuthorizationError`.
- Executes strictly parameterized, transaction-local PostgreSQL session configuration (`set_config('app.organization_id', $1, true)` / `set_config('app.actor_user_id', $2, true)`) with zero string interpolation so pooled connections can never retain tenant context after `COMMIT` or `ROLLBACK`.
- Tenant-scoped tables enforce `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` with explicit `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies (`USING` + `WITH CHECK`), paired with `NOBYPASSRLS` runtime roles.
- `audit_events` enforces an append-only PostgreSQL `BEFORE UPDATE OR DELETE` immutability trigger.
- **Boundary Notice:** STEP 03 tenant RLS policies establish foundational organization isolation and are NOT complete production clinical authorization; future patient clinical access must additionally enforce application-level identity verification, care relationships, guardian authority, and explicit consent grants.

---

## 3. Security Verification Checklist for Upcoming Steps

- **STEP 03 (Completed):** Dependency audit (`0` vulnerabilities after scoped `effect@3.22.6` override), role privilege & PUBLIC revocation audit, PostgreSQL RLS integration tests (Org A vs Org B read/write isolation, missing context denial, rollback safety, single-connection pool reuse), immutable `audit_events` trigger, and browser bundle secret isolation check.
- **STEP 04 (Completed):** Better Auth `1.7.30` with scrypt password hashing, database-backed sessions (`cookieCache: false` for immediate revocation/suspension), HttpOnly/SameSite/Secure cookies, TOTP MFA + encrypted recovery codes + `sessions.mfa_verified_at` anti-bypass enforcement, hashed email OTP, conditional Google OAuth (disabled by default, implicit linking disabled), persistent PostgreSQL rate limiting (`auth_rate_limit_buckets`, ignoring spoofed proxy headers by default), immutable `security_events` trigger, CSRF/trusted-origin & redirect allowlist guards, local operator admin bootstrap CLI, and 53 passing automated security tests.
- **STEP 05 (Completed):** Centralized deny-by-default RBAC/ReBAC authorization engine (`PLATFORM_ROLE_PERMISSIONS`, `ORGANIZATION_ROLE_PERMISSIONS`, reserved inactive future roles), multi-role platform admin support with self-escalation denial & MFA enforcement, PostgreSQL `FORCE ROW LEVEL SECURITY` across all organization/member/branch/invitation/settings tables (`0` `BYPASSRLS`, `SELF_MEMBERSHIP_LOOKUP` & `SELF_INVITATION_LOOKUP` scopes), atomic concurrency-safe onboarding approval & SHA-256 single-use expiring staff invitations, transactional MFA ownership transfer, live-verified active workspace switching, BMDC synthetic doctor verification compliance workflow, append-only verification triggers, and 63 passing tests (including 30 PostgreSQL security scenarios).
- **STEP 06 (Next):** Persistent 3-category subscription engine, separated double-entry BDT ledger, and sandbox payment provider adapters (bKash/SSLCOMMERZ live mode stays disabled until certified).

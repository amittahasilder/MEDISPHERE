# MediSphere Enterprise Authentication & Identity Architecture (STEP 04)

## 1. Selected Authentication Library & Compatibility

- **Library:** `better-auth@1.7.30` (stable GA, zero pre-release packages)
- **Email Transport:** `nodemailer@10.6.4` (SMTP adapter) + isolated `local_test` mailbox for dev/test
- **Verified Stack Compatibility:** Next.js `16.5.0` App Router (`src/proxy.ts`), React `19.3.1`, TypeScript `5.9.3` strict mode, Prisma `7.10.1` (`@prisma/adapter-pg@7.10.1` + `pg@8.23.1`), PostgreSQL `19.0`, Node.js `v26.13.1`, Vitest `5.1.2`.
- **Audit Status:** `0 vulnerabilities` across both `npm.cmd audit` and `npm.cmd audit --omit=dev` (preserving the narrowly scoped `@prisma/config > effect@3.22.6` override).

---

## 2. Single Global Human Identity Model

MediSphere uses one global `users` identity table (`UUID` primary keys, case-insensitive unique `email`) capable of holding multiple authorized roles over time without duplicate accounts:

- **Patient (`intent: "PATIENT"`):** Creates an adult-confirmed `user_profiles` record (`isAdultConfirmed: true` mandatory; independent child signup disabled; Kids/Adult/Senior Zones are patient experiences, with guardian-managed child profiles scheduled for STEP 06).
- **Doctor Applicant (`intent: "DOCTOR"`):** Creates a `doctor_applications` record with `verification_status = UNVERIFIED` (optional BMDC registration number and specialty). **Never** grants verified doctor badges or clinical privileges on signup.
- **Organization Onboarding (`intent: "ORGANIZATION"`):** Creates an `organization_onboarding_requests` record with `status = PENDING_VERIFICATION`. Full organization memberships, RBAC, and ReBAC arrive in STEP 05.
- **Platform Administrators:** Never created via public signup. Elevated exclusively via the interactive local operator CLI (`node scripts/auth/bootstrap-admin.mjs --confirm-local-operator`), which enforces `mfa_enforced = true` and records immutable `PLATFORM_ADMIN_BOOTSTRAPPED` audit events.

---

## 3. Session, Password & Origin Security

- **Password Hashing:** Audited `scrypt` (via Better Auth's `@noble/hashes` implementation). Enforces `10..128` chars with uppercase, lowercase, digit, and symbol. Plaintext passwords are never stored or logged.
- **Database-Backed Sessions (Zero Cookie Cache):** `session.cookieCache` is intentionally **disabled** so session revocation, logout, password-reset session invalidation, and account suspension (`SUSPENDED`/`DEACTIVATED`) take effect immediately on the very next server request.
- **Cookie Security:** `HttpOnly`, `SameSite=Lax`, `Secure` in production (`NODE_ENV=production`), zero tokens in `localStorage`.
- **Recent Authentication Window:** Sensitive actions (change password, MFA disable, recovery code rotation) require `requireRecentAuthentication()` (default `10` minutes).
- **CSRF, Origin & Redirect Protection:** State-changing endpoints validate `Origin`/`Referer` against `TRUSTED_ORIGINS` (`isTrustedRequestOrigin`), and redirect parameters enforce a strict relative same-origin allowlist (`sanitizeRedirectPath`).
- **Defense-in-Depth:** `src/proxy.ts` provides a fast cookie-presence redirect for `/account/*`, while every protected Server Component and Route Handler performs full PostgreSQL session + status + email verification + MFA validation via `src/platform/authz/server.ts`.

---

## 4. MFA (TOTP + Recovery Codes + Email OTP) & Bypass Prevention

- **Enrollment:** `twoFactor` plugin (`issuer: "MediSphere"`, `skipVerificationOnEnable: false`) requires confirming a live 6-digit TOTP code before activating MFA.
- **Recovery Codes:** 10 encrypted single-use backup codes generated on enrollment; rotation requires password + recent authentication + active MFA.
- **Temporary MFA Lockout:** Built-in `accountLockout` (`maxAttempts: 5`, temporary cooldown — no permanent lockout).
- **Email OTP:** `emailOTP` plugin configured with `storeOTP: "hashed"`, `allowedAttempts: 3`, `expiresIn: 300`, `disableSignUp: true`.
- **Anti-Bypass Interlock (`sessions.mfa_verified_at`):** Completing TOTP/backup-code/2FA-OTP verification stamps `sessions.mfa_verified_at` in PostgreSQL. `requireMfa()` enforces **both** `user.twoFactorEnabled === true` **and** `session.mfaVerifiedAt !== null`, blocking MFA bypass via OAuth login, alternate API routes, or direct session creation.
- **SMS OTP Notice:** SMS OTP is **not** enabled and not claimed operational without a configured and tested Bangladesh SMS provider.

---

## 5. Email Delivery & Google OAuth Setup

### Email Delivery Modes (`src/platform/email/`)
- **`local_test`** (development/test only; blocked in `APP_ENV=production`): Isolated in-memory mailbox. Verification links, reset tokens, and OTP codes are never logged or returned in public HTTP responses.
- **`live_smtp`**: Real Nodemailer SMTP delivery — **disabled by default** (`EMAIL_LIVE_DELIVERY_ENABLED=false`). To enable in a verified environment:
  - Set `EMAIL_PROVIDER=smtp`, `EMAIL_LIVE_DELIVERY_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in `.env.local` (never commit!).
- **`unconfigured`**: Honest fail-closed state when neither live SMTP nor local test mailbox is enabled.

### Google OAuth Configuration (`GOOGLE_OAUTH_ENABLED=false` by default)
- Remains **disabled** until valid server credentials are supplied (zero fake OAuth buttons or responses).
- OAuth tokens are encrypted at rest (`encryptOAuthTokens: true`), state is DB-backed (`storeStateStrategy: "database"`), and implicit account linking by unverified email match is **disabled** (`disableImplicitLinking: true`, `trustedProviders: []`).
- **Local setup when ready:**
  1. Create an OAuth 2.0 Web Client in Google Cloud Console.
  2. Register Authorized Redirect URI: `<APP_URL>/api/auth/callback/google` (e.g., `http://localhost:3000/api/auth/callback/google`).
  3. Set `GOOGLE_OAUTH_ENABLED=true`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` in Git-ignored `.env.local`.

---

## 6. Persistent Rate Limiting & Immutable Audit Trail

- **Database Rate Limiting:** Both Better Auth's `rate_limits` table and MediSphere's `auth_rate_limit_buckets` enforce account-level (SHA-256 email hash) and trusted-IP limits on registration, login, forgot-password, resend-verification, OTP, and MFA verification with temporary cooldown decay (never permanent lockouts). Client-spoofable `X-Forwarded-For` headers are ignored unless `TRUST_PROXY_HEADERS=true`.
- **Immutable Audit Dual-Write:** Every auth/security event writes sanitized metadata (scrubbing passwords, OTPs, tokens, cookies, MFA secrets, recovery codes, and PHI) into both `audit_events` (via `withPlatformSystemTransaction`, preserving `FORCE RLS`) and `security_events` (protected by a statement-level PostgreSQL immutability trigger blocking `UPDATE`/`DELETE`).

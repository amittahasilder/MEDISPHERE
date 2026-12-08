# MediSphere

MediSphere is a production-oriented, Bangladesh-first, AI-powered healthcare SaaS business platform built as a modular monolith with Next.js 16 App Router, strict TypeScript, PostgreSQL 19, and Prisma 7.

> **Current Stage:** STEP 05 Complete — Enterprise RBAC, ReBAC & Multi-Tenant Organization System: Centralized Permission Matrix, PostgreSQL 19 `FORCE ROW LEVEL SECURITY` (`0` `BYPASSRLS`), Multi-Role Platform & Organization Workspaces, Cryptographic Staff Invitations, Workspace Switching, BMDC Doctor Verification Foundation, 9 Bilingual Management Pages & 63 Passing Security Tests (No live clinical workflows, no live payments, no production patient data).

---

## Verified Runtime & Toolchain

| Component | Verified Version / Status |
|---|---|
| Node.js | `v26.13.1` |
| npm | `11.20.0` (invoked via `npm.cmd` / `npx.cmd` on Windows PowerShell) |
| Next.js | `16.5.0` (App Router + `src/proxy.ts`) |
| React / React DOM | `19.3.1` |
| TypeScript | `5.9.3` (strict mode enabled) |
| Tailwind CSS | `4.3.5` (`@tailwindcss/postcss`) |
| Zod | `4.6.7` |
| Prisma ORM | `7.10.1` (`@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`; `@prisma/config > effect` overridden to `3.22.6` -> `0` vulnerabilities) |
| Authentication | `better-auth@1.7.30` (scrypt, DB sessions, TOTP MFA, hashed Email OTP, conditional Google OAuth) |
| Email Delivery | `nodemailer@10.6.4` SMTP adapter + isolated `local_test` mailbox (live SMTP disabled by default) |
| Logging | `pino@10.4.0` (PHI/PII & secret redaction enabled) |
| ESLint | `9.39.5` + `eslint-config-next@16.5.0` |
| Vitest | `5.1.2` + `vite@8.4.1` |
| Database | PostgreSQL `19.0` (`medisphere_dev`, `medisphere_test`, `medisphere_shadow` with 4 least-privilege `SCRAM-SHA-256` roles & `FORCE ROW LEVEL SECURITY`) |

---

## Windows PowerShell Commands

Windows PowerShell `ExecutionPolicy` is left untouched; use `npm.cmd`, `npx.cmd`, and `node` directly:

```powershell
# Install dependencies
npm.cmd install

# Provision local PostgreSQL 19 databases & least-privilege roles (interactive, zero-echo)
node scripts/db/provision-local.mjs
npm.cmd run db:verify:roles

# Prisma validation, client generation & migrations
npm.cmd run prisma:validate
npm.cmd run prisma:generate
npm.cmd run prisma:migrate:dev
npm.cmd run prisma:migrate:test

# Quality, security & test gates
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run test:unit
npm.cmd run test:integration
npm.cmd test
npm.cmd audit
npm.cmd audit --omit=dev
npm.cmd run security:scan

# Production build, bundle secret check & local dev server
npm.cmd run build
npm.cmd run security:bundle
npm.cmd run dev
```

---

## Environment File Separation (Git-Ignored)

Never commit real environment files or store PostgreSQL admin credentials in application files:

- `.env.local` — Next.js runtime **only** (`DATABASE_URL` using DML-only `medisphere_dev_app` with `NOBYPASSRLS`; zero migration credentials).
- `.env.prisma` — Prisma CLI migrations **only** (`DIRECT_DATABASE_URL` + `SHADOW_DATABASE_URL` using `medisphere_dev_migrator`; not loaded by Next.js).
- `.env.test.local` — Automated integration tests & test migrations **only** (`TEST_DATABASE_URL` + `TEST_DIRECT_DATABASE_URL`).
- `.env.example` — Sanitized template with non-secret placeholders only (safe to commit).

All safety kill switches remain fail-closed (`CLINICAL_AI_ENABLED=false`, `LIVE_MEDICAL_SERVICES_ENABLED=false`, `LIVE_PAYMENTS_ENABLED=false`, `BKASH_LIVE_ENABLED=false`, `SSLCOMMERZ_LIVE_ENABLED=false`).

---

## Endpoints & Pages Available

- `/` — Minimal MediSphere engineering foundation status page displaying live PostgreSQL readiness, safety kill switches, 3-category subscription foundation, and 14 domain boundaries.
- `/api/health` — Live liveness & readiness endpoint probing PostgreSQL via `SELECT 1` with bounded timeout and zero secret exposure.
- `/login`, `/register`, `/register/patient`, `/register/doctor`, `/register/organization`, `/verify-email`, `/forgot-password`, `/reset-password` — Bilingual (EN/BN) authentication pages.
- `/account`, `/account/security`, `/account/sessions`, `/account/workspaces` — Server-protected account profile, TOTP MFA/security, active session management, and multi-tenant workspace switching pages.
- `/organization/onboarding`, `/organization/settings`, `/organization/branches`, `/organization/members`, `/organization/invitations` — Multi-tenant healthcare organization onboarding, settings, branch isolation, staff roles, ownership transfer, and SHA-256 invitation management pages.
- `/admin/organizations`, `/admin/doctors`, `/admin/security` — MFA-protected compliance queues (organization onboarding, BMDC doctor verification) and platform role / security audit views.
- `/api/auth/*`, `/api/account/*`, `/api/organization/*`, `/api/doctor/application`, `/api/admin/*`, `/api/clinical/privilege-check` — Hardened authentication, multi-tenant organization, compliance review, and deny-by-default authorization endpoints.

---

## Documentation Index

- [Architecture Specification](docs/ARCHITECTURE.md)
- [Authentication & Identity Architecture](docs/AUTHENTICATION_ARCHITECTURE.md)
- [Authorization Architecture (RBAC + ReBAC)](docs/AUTHORIZATION_ARCHITECTURE.md)
- [Multi-Tenancy & PostgreSQL RLS](docs/MULTI_TENANCY.md)
- [Role & Permission Matrix](docs/ROLE_PERMISSION_MATRIX.md)
- [Organization Onboarding Workflow](docs/ORGANIZATION_ONBOARDING.md)
- [Doctor Verification Workflow](docs/DOCTOR_VERIFICATION.md)
- [Database Architecture & Subscription Schema Design](docs/DATABASE_ARCHITECTURE.md)
- [Database Design Specification](docs/DATABASE_DESIGN.md)
- [Security & Safety Model](docs/SECURITY_MODEL.md)
- [Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Development Progress Log](docs/DEVELOPMENT_PROGRESS.md)
- [Prisma Workflow Notes](prisma/README.md)
- [Agent & Permanent GitHub Workflow Rules](AGENTS.md)

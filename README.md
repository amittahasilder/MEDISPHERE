# MediSphere

MediSphere is a production-oriented, Bangladesh-first, AI-powered healthcare SaaS business platform built as a modular monolith with Next.js App Router, strict TypeScript, PostgreSQL 19, and Prisma 7.

> **Current Stage:** STEP 02 — Professional Project Foundation (No live clinical workflows, no live payments, no production patient data).

---

## Verified Local Runtime & Toolchain

| Component | Verified Version / Status |
|---|---|
| Node.js | `v26.13.1` |
| npm | `11.20.0` (invoked via `npm.cmd` / `npx.cmd` on Windows PowerShell) |
| Next.js | `16.5.0` (App Router + `src/proxy.ts`) |
| React / React DOM | `19.3.1` |
| TypeScript | `5.9.3` (strict mode enabled) |
| Tailwind CSS | `4.3.5` (`@tailwindcss/postcss`) |
| Zod | `4.6.7` |
| Prisma ORM | `7.10.1` (`@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`) |
| Logging | `pino@10.4.0` (PHI/PII & secret redaction enabled) |
| ESLint | `9.39.5` + `eslint-config-next@16.5.0` |
| Vitest | `5.1.2` + `vite@8.4.1` |
| Target Database | PostgreSQL `19.0` (verified running locally on `127.0.0.1:5432`, provisioning deferred to STEP 03) |

---

## Windows PowerShell Command Convention

On this Windows workstation, PowerShell `ExecutionPolicy` is left untouched (`Undefined` / `Restricted`), which blocks `.ps1` shims. Use `npm.cmd` and `npx.cmd` directly:

```powershell
# Install dependencies
npm.cmd install

# Validate Prisma schema & generate TypeScript client (offline, does not connect to DB)
npm.cmd run prisma:validate
npm.cmd run prisma:generate

# Quality checks & tests
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test

# Production build & local development server
npm.cmd run build
npm.cmd run dev
```

---

## Environment Setup

1. Copy `.env.example` to `.env.local` when configuring local settings (never commit `.env` or `.env.local`).
2. Leave `DATABASE_URL` empty during STEP 02; dedicated PostgreSQL 19 roles and databases (`medisphere_dev`, `medisphere_test`) will be provisioned in STEP 03.
3. Keep all clinical and live payment kill switches disabled:
   - `CLINICAL_AI_ENABLED=false`
   - `LIVE_MEDICAL_SERVICES_ENABLED=false`
   - `LIVE_PAYMENTS_ENABLED=false`
   - `BKASH_LIVE_ENABLED=false`
   - `SSLCOMMERZ_LIVE_ENABLED=false`

---

## Endpoints Available in STEP 02

- `/` — Minimal MediSphere engineering foundation status page verifying Next.js App Router and Tailwind CSS rendering.
- `/api/health` — Liveness & readiness endpoint distinguishing application availability (`status: "ok"`, `liveness: "available"`) from unconfigured database readiness (`readiness: "not_ready"`, `checks.database.status: "unconfigured"`).

---

## Documentation Index

- [Architecture Specification](docs/ARCHITECTURE.md)
- [Security & Safety Model](docs/SECURITY_MODEL.md)
- [Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md)
- [Development Progress Log](docs/DEVELOPMENT_PROGRESS.md)
- [Prisma Preparation Notes](prisma/README.md)

---

## Known Limitations (STEP 02)

- Database roles, databases, Row-Level Security (RLS) policies, and migrations are not provisioned yet (scheduled for STEP 03).
- Authentication (`better-auth`), end-to-end tests (`@playwright/test`), and user-facing portals/dashboards are not implemented yet.
- All subscription prices in `src/modules/subscriptions/domain/catalog.ts` are configurable development placeholders in integer BDT paisa, not approved commercial pricing.
- Live payments (bKash / SSLCOMMERZ), patient-specific clinical AI, and live medical services are hard-disabled via dual-key fail-closed safety gates.

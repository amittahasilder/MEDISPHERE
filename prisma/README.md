# MediSphere Prisma & PostgreSQL 19 Foundation (STEP 03)

## Verified Compatibility & Remediation

- **Database Engine:** PostgreSQL `19.0` (running locally on `127.0.0.1:5432`).
- **ORM Stack:** `prisma@7.10.1`, `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`.
- **Security Remediation:** Narrow npm override pins `@prisma/config > effect` to `3.22.6` (remediating `GHSA-7589-6fvf-x4pw` with `0` audit vulnerabilities).
- **Schema Organization:** Modular multi-file Prisma 7 directory (`prisma/schema/`) configured in `prisma.config.ts` with explicit `shadowDatabaseUrl`.

## Provisioning & Migration Workflow

1. **Provision locally (interactive zero-echo PostgreSQL admin auth — never paste passwords in chat):**
   ```powershell
   node scripts/db/provision-local.mjs
   ```
2. **Verify least-privilege roles & PUBLIC revocation:**
   ```powershell
   npm.cmd run db:verify:roles
   ```
3. **Create / apply dev migrations (uses `.env.prisma`: `medisphere_dev_migrator` + `medisphere_shadow`):**
   ```powershell
   npm.cmd run prisma:migrate:dev
   ```
4. **Apply versioned migrations to test DB (uses `.env.test.local`: `medisphere_test_migrator`):**
   ```powershell
   npm.cmd run prisma:migrate:test
   ```
5. **Run RLS PostgreSQL integration tests (uses `medisphere_test_app` with `NOBYPASSRLS`):**
   ```powershell
   npm.cmd run test:integration
   ```

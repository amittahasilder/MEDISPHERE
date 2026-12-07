import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { defineConfig } from "prisma/config";

/**
 * Prisma 7 configuration for MediSphere (PostgreSQL 19).
 *
 * Credential Separation Guarantee:
 * - Prisma CLI migrations load credentials strictly from `.env.prisma`
 *   (or `.env.test.local` when `PRISMA_TARGET=test`) — NEVER from `.env.local`.
 * - Next.js runtime uses `.env.local` (`DATABASE_URL` -> restricted `medisphere_dev_app` role),
 *   so migration credentials (`DIRECT_DATABASE_URL`, `SHADOW_DATABASE_URL`) stay out of
 *   the application runtime environment.
 * - Uses an explicitly provisioned `SHADOW_DATABASE_URL` (`medisphere_shadow`) so the
 *   migration role does not require `CREATEDB` privileges.
 */
const prismaTarget = process.env.PRISMA_TARGET === "test" ? "test" : "dev";
const envFilename = prismaTarget === "test" ? ".env.test.local" : ".env.prisma";
const envFilePath = path.resolve(process.cwd(), envFilename);

if (fs.existsSync(envFilePath)) {
  dotenv.config({ path: envFilePath, override: false });
}

// Offline placeholder used ONLY when no migration env file exists yet (e.g. `prisma validate` / `prisma generate`)
const OFFLINE_UNCONFIGURED_URL =
  "postgresql://unconfigured:unconfigured@127.0.0.1:5432/medisphere_unconfigured?schema=public";

const migrationUrl =
  prismaTarget === "test"
    ? process.env.TEST_DIRECT_DATABASE_URL?.trim() || OFFLINE_UNCONFIGURED_URL
    : process.env.DIRECT_DATABASE_URL?.trim() || OFFLINE_UNCONFIGURED_URL;

const shadowUrl =
  prismaTarget === "test"
    ? undefined
    : process.env.SHADOW_DATABASE_URL?.trim() || undefined;

export default defineConfig({
  schema: "prisma/schema",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: migrationUrl,
    ...(shadowUrl ? { shadowDatabaseUrl: shadowUrl } : {}),
  },
});

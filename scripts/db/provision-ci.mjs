#!/usr/bin/env node
/**
 * MediSphere Ephemeral CI PostgreSQL 19 Provisioner (GitHub Actions ONLY)
 *
 * Refuses to execute unless `CI=true` and `MEDISPHERE_CI_EPHEMERAL_DB=true`.
 * Provisions isolated `medisphere_test` + least-privilege roles (`medisphere_test_migrator`,
 * `medisphere_test_app` with NOBYPASSRLS) inside an ephemeral CI Postgres container
 * using randomly generated passwords and writes `.env.test.local` in the runner workspace.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

if (
  process.env.CI !== "true" ||
  process.env.MEDISPHERE_CI_EPHEMERAL_DB !== "true"
) {
  console.error(
    "[BLOCKED] provision-ci.mjs may only execute inside ephemeral CI environments.",
  );
  process.exit(1);
}

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const PG_HOST = process.env.CI_PG_HOST || "127.0.0.1";
const PG_PORT = Number.parseInt(process.env.CI_PG_PORT || "5432", 10);
const ADMIN_USER = process.env.CI_PG_ADMIN_USER || "postgres";
const ADMIN_PASSWORD = process.env.CI_PG_ADMIN_PASSWORD || "";

if (!ADMIN_PASSWORD) {
  console.error("[ERROR] CI_PG_ADMIN_PASSWORD is required in ephemeral CI.");
  process.exit(1);
}

function quoteLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function main() {
  const migratorPass = crypto.randomBytes(24).toString("base64url");
  const appPass = crypto.randomBytes(24).toString("base64url");

  const admin = new Client({
    host: PG_HOST,
    port: PG_PORT,
    user: ADMIN_USER,
    password: ADMIN_PASSWORD,
    database: "postgres",
    connectionTimeoutMillis: 10_000,
  });

  await admin.connect();
  try {
    await admin.query("SET password_encryption = 'scram-sha-256'");
    const attrs =
      "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS";

    await admin.query(
      `CREATE ROLE medisphere_test_migrator WITH ${attrs} PASSWORD ${quoteLiteral(migratorPass)}`,
    );
    await admin.query(
      `CREATE ROLE medisphere_test_app WITH ${attrs} PASSWORD ${quoteLiteral(appPass)}`,
    );
    await admin.query(
      "ALTER ROLE medisphere_test_app SET statement_timeout = '10s'",
    );
    await admin.query(
      "ALTER ROLE medisphere_test_app SET lock_timeout = '5s'",
    );
    await admin.query(
      "CREATE DATABASE medisphere_test OWNER medisphere_test_migrator ENCODING 'UTF8'",
    );
    await admin.query("REVOKE ALL ON DATABASE medisphere_test FROM PUBLIC");
    await admin.query(
      "GRANT ALL ON DATABASE medisphere_test TO medisphere_test_migrator",
    );
    await admin.query(
      "GRANT CONNECT, TEMP ON DATABASE medisphere_test TO medisphere_test_app",
    );
  } finally {
    await admin.end();
  }

  const testDb = new Client({
    host: PG_HOST,
    port: PG_PORT,
    user: ADMIN_USER,
    password: ADMIN_PASSWORD,
    database: "medisphere_test",
    connectionTimeoutMillis: 10_000,
  });

  await testDb.connect();
  try {
    await testDb.query(
      "ALTER SCHEMA public OWNER TO medisphere_test_migrator",
    );
    await testDb.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await testDb.query(
      "GRANT ALL ON SCHEMA public TO medisphere_test_migrator",
    );
    await testDb.query("GRANT USAGE ON SCHEMA public TO medisphere_test_app");
    await testDb.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE medisphere_test_migrator IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC",
    );
    await testDb.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE medisphere_test_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO medisphere_test_app",
    );
    await testDb.query(
      "ALTER DEFAULT PRIVILEGES FOR ROLE medisphere_test_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO medisphere_test_app",
    );
  } finally {
    await testDb.end();
  }

  const testRuntimeUrl = `postgresql://medisphere_test_app:${appPass}@${PG_HOST}:${PG_PORT}/medisphere_test?schema=public`;
  const testMigratorUrl = `postgresql://medisphere_test_migrator:${migratorPass}@${PG_HOST}:${PG_PORT}/medisphere_test?schema=public`;

  fs.writeFileSync(
    path.join(ROOT_DIR, ".env.test.local"),
    [
      `TEST_DATABASE_URL=${testRuntimeUrl}`,
      `TEST_DIRECT_DATABASE_URL=${testMigratorUrl}`,
      "",
    ].join("\n"),
    { encoding: "utf8", mode: 0o600 },
  );

  console.log("[CI DB] Ephemeral medisphere_test provisioned cleanly.");
}

main().catch((error) => {
  console.error("[CI DB ERROR]", error.message);
  process.exit(1);
});

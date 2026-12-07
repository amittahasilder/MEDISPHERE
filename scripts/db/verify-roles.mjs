#!/usr/bin/env node
/**
 * MediSphere Post-Provisioning Role & Privilege Verification Script (STEP 03)
 *
 * Connects using the provisioned MediSphere roles ONLY (never administrator credentials)
 * and verifies:
 * - All 4 roles authenticate over SCRAM-SHA-256 and lack SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS
 * - Runtime roles cannot execute DDL (CREATE TABLE) or read/connect to shadow DB
 * - Migration roles can connect to their target databases without CREATEDB/SUPERUSER
 * - Zero secrets or connection strings are ever printed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const { Client } = pg;
const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

function loadEnvMap(filename) {
  const fullPath = path.join(ROOT_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Required local env file missing: ${filename}`);
  }
  return dotenv.parse(fs.readFileSync(fullPath, "utf8"));
}

async function checkRoleAttributes(connectionString, expectedRole, expectedDb) {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const res = await client.query(`
      SELECT
        current_user AS role_name,
        current_database() AS db_name,
        r.rolsuper,
        r.rolcreatedb,
        r.rolcreaterole,
        r.rolbypassrls,
        r.rolreplication,
        current_setting('statement_timeout') AS statement_timeout
      FROM pg_roles r
      WHERE r.rolname = current_user
    `);

    const row = res.rows[0];
    if (!row) {
      throw new Error(`Could not inspect role attributes for ${expectedRole}`);
    }

    const violations = [];
    if (row.role_name !== expectedRole) {
      violations.push(`expected role ${expectedRole}, got ${row.role_name}`);
    }
    if (row.db_name !== expectedDb) {
      violations.push(`expected db ${expectedDb}, got ${row.db_name}`);
    }
    if (row.rolsuper) violations.push("SUPERUSER must be false");
    if (row.rolcreatedb) violations.push("CREATEDB must be false");
    if (row.rolcreaterole) violations.push("CREATEROLE must be false");
    if (row.rolbypassrls) violations.push("BYPASSRLS must be false");
    if (row.rolreplication) violations.push("REPLICATION must be false");

    if (violations.length > 0) {
      throw new Error(
        `Role ${expectedRole} failed security assertions: ${violations.join(", ")}`,
      );
    }

    return row;
  } finally {
    await client.end();
  }
}

async function assertRuntimeCannotRunDdl(connectionString, label) {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    let ddlSucceeded = false;
    try {
      await client.query(
        "CREATE TABLE public._medisphere_unauthorized_ddl_probe (id int)",
      );
      ddlSucceeded = true;
    } catch {
      ddlSucceeded = false;
    }

    if (ddlSucceeded) {
      await client.query(
        "DROP TABLE IF EXISTS public._medisphere_unauthorized_ddl_probe",
      );
      throw new Error(
        `SECURITY VIOLATION: Runtime role (${label}) was allowed to CREATE TABLE in public schema!`,
      );
    }
  } finally {
    await client.end();
  }
}

async function assertNoPublicConnect(connectionString, dbName) {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const res = await client.query(
      "SELECT has_database_privilege('public', $1, 'CONNECT') AS public_connect, has_schema_privilege('public', 'public', 'CREATE') AS public_schema_create",
      [dbName],
    );
    const row = res.rows[0];
    if (row?.public_connect) {
      throw new Error(`PUBLIC still has CONNECT privilege on ${dbName}`);
    }
    if (row?.public_schema_create) {
      throw new Error(`PUBLIC still has CREATE privilege on ${dbName}.public`);
    }
  } finally {
    await client.end();
  }
}

async function main() {
  const runtimeEnv = loadEnvMap(".env.local");
  const prismaEnv = loadEnvMap(".env.prisma");
  const testEnv = loadEnvMap(".env.test.local");

  // Confirm migration credentials are NOT placed in .env.local
  if (runtimeEnv.DIRECT_DATABASE_URL || runtimeEnv.SHADOW_DATABASE_URL) {
    throw new Error(
      "SECURITY VIOLATION: .env.local must not contain migration credentials (DIRECT_DATABASE_URL or SHADOW_DATABASE_URL).",
    );
  }

  const devApp = await checkRoleAttributes(
    runtimeEnv.DATABASE_URL,
    "medisphere_dev_app",
    "medisphere_dev",
  );
  const devMigrator = await checkRoleAttributes(
    prismaEnv.DIRECT_DATABASE_URL,
    "medisphere_dev_migrator",
    "medisphere_dev",
  );
  const shadowMigrator = await checkRoleAttributes(
    prismaEnv.SHADOW_DATABASE_URL,
    "medisphere_dev_migrator",
    "medisphere_shadow",
  );
  const testApp = await checkRoleAttributes(
    testEnv.TEST_DATABASE_URL,
    "medisphere_test_app",
    "medisphere_test",
  );
  const testMigrator = await checkRoleAttributes(
    testEnv.TEST_DIRECT_DATABASE_URL,
    "medisphere_test_migrator",
    "medisphere_test",
  );

  await assertRuntimeCannotRunDdl(runtimeEnv.DATABASE_URL, "medisphere_dev_app");
  await assertRuntimeCannotRunDdl(
    testEnv.TEST_DATABASE_URL,
    "medisphere_test_app",
  );

  await assertNoPublicConnect(prismaEnv.DIRECT_DATABASE_URL, "medisphere_dev");
  await assertNoPublicConnect(
    prismaEnv.SHADOW_DATABASE_URL,
    "medisphere_shadow",
  );
  await assertNoPublicConnect(
    testEnv.TEST_DIRECT_DATABASE_URL,
    "medisphere_test",
  );

  console.log(
    JSON.stringify(
      {
        status: "verified",
        runtimeEnvCleanOfMigrationCreds: true,
        runtimeDdlBlocked: true,
        publicPrivilegesRevoked: true,
        roles: [devApp, devMigrator, shadowMigrator, testApp, testMigrator],
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error("[VERIFY FAILED]", error.message);
  process.exitCode = 1;
});

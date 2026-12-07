#!/usr/bin/env node
/**
 * MediSphere Local PostgreSQL 19 Provisioning Script (STEP 03)
 *
 * Security Guarantees:
 * - Prompts locally for PostgreSQL administrator credentials with zero terminal echo.
 * - Never prints passwords, connection URIs, or secrets to stdout/stderr.
 * - Never writes PostgreSQL administrator credentials to any file.
 * - Never inspects, modifies, resets, or deletes any unrelated databases on the host.
 * - Enforces SCRAM-SHA-256 authentication and cryptographically random credentials.
 * - Provisions 3 isolated MediSphere databases and 4 least-privilege roles:
 *     Databases: medisphere_dev, medisphere_test, medisphere_shadow
 *     Roles:     medisphere_dev_migrator, medisphere_dev_app,
 *                medisphere_test_migrator, medisphere_test_app
 * - Writes cleanly separated gitignored env files:
 *     .env.local      -> Next.js runtime ONLY (medisphere_dev_app; zero migration creds)
 *     .env.prisma     -> Prisma CLI migrations ONLY (medisphere_dev_migrator + shadow DB)
 *     .env.test.local -> Test runtime & test migrations ONLY (medisphere_test_*)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const PG_HOST = process.env.MEDISPHERE_PG_HOST || "127.0.0.1";
const PG_PORT = Number.parseInt(process.env.MEDISPHERE_PG_PORT || "5432", 10);

const DATABASES = Object.freeze({
  dev: "medisphere_dev",
  test: "medisphere_test",
  shadow: "medisphere_shadow",
});

const ROLES = Object.freeze({
  devMigrator: "medisphere_dev_migrator",
  devApp: "medisphere_dev_app",
  testMigrator: "medisphere_test_migrator",
  testApp: "medisphere_test_app",
});

function generateStrongPassword() {
  // 32 bytes -> 43 URL-safe base64url chars (~256 bits entropy, no URI escaping issues)
  return crypto.randomBytes(32).toString("base64url");
}

function generateAuthSecret() {
  return crypto.randomBytes(36).toString("base64url");
}

function quoteLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function promptVisible(question, defaultValue) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    const suffix = defaultValue ? ` [${defaultValue}]` : "";
    rl.question(`${question}${suffix}: `, (answer) => {
      rl.close();
      const trimmed = answer.trim();
      resolve(trimmed || defaultValue || "");
    });
  });
}

function promptHiddenPassword(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new Error(
          "Interactive TTY required for PostgreSQL administrator password entry.",
        ),
      );
      return;
    }

    process.stdout.write(`${question}: `);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let password = "";

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          // Ctrl+C
          cleanup();
          process.stdout.write("\n");
          reject(new Error("Provisioning canceled by user."));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          cleanup();
          process.stdout.write("\n");
          resolve(password);
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (password.length > 0) {
            password = password.slice(0, -1);
          }
          continue;
        }
        password += ch;
      }
    };

    stdin.on("data", onData);
  });
}

async function ensureRole(client, roleName, password, statementTimeout) {
  await client.query("SET password_encryption = 'scram-sha-256'");

  const exists = await client.query(
    "SELECT 1 FROM pg_roles WHERE rolname = $1",
    [roleName],
  );

  const roleAttrs =
    "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS";

  if (exists.rowCount === 0) {
    await client.query(
      `CREATE ROLE ${roleName} WITH ${roleAttrs} PASSWORD ${quoteLiteral(password)}`,
    );
    console.log(`  [+] Created role ${roleName} (SCRAM-SHA-256, least-privilege)`);
  } else {
    await client.query(
      `ALTER ROLE ${roleName} WITH ${roleAttrs} PASSWORD ${quoteLiteral(password)}`,
    );
    console.log(`  [*] Updated role ${roleName} (SCRAM-SHA-256, attributes hardened)`);
  }

  await client.query(
    `ALTER ROLE ${roleName} SET statement_timeout = ${quoteLiteral(statementTimeout)}`,
  );
  await client.query(`ALTER ROLE ${roleName} SET lock_timeout = '5s'`);
  await client.query(
    `ALTER ROLE ${roleName} SET idle_in_transaction_session_timeout = '30s'`,
  );
}

async function ensureDatabase(client, dbName, ownerRole) {
  const exists = await client.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [dbName],
  );

  if (exists.rowCount === 0) {
    await client.query(
      `CREATE DATABASE ${dbName} OWNER ${ownerRole} ENCODING 'UTF8'`,
    );
    console.log(`  [+] Created database ${dbName} (owner: ${ownerRole})`);
  } else {
    await client.query(`ALTER DATABASE ${dbName} OWNER TO ${ownerRole}`);
    console.log(`  [*] Verified database ${dbName} (owner: ${ownerRole})`);
  }

  await client.query(`REVOKE ALL ON DATABASE ${dbName} FROM PUBLIC`);
  await client.query(`GRANT ALL ON DATABASE ${dbName} TO ${ownerRole}`);
}

async function configureDatabaseSchemaPrivileges({
  adminUser,
  adminPassword,
  dbName,
  migratorRole,
  appRole,
}) {
  const dbClient = new Client({
    host: PG_HOST,
    port: PG_PORT,
    user: adminUser,
    password: adminPassword,
    database: dbName,
    connectionTimeoutMillis: 5000,
  });

  await dbClient.connect();
  try {
    await dbClient.query(`ALTER SCHEMA public OWNER TO ${migratorRole}`);
    await dbClient.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await dbClient.query(`GRANT ALL ON SCHEMA public TO ${migratorRole}`);

    if (appRole) {
      await dbClient.query(
        `GRANT CONNECT, TEMP ON DATABASE ${dbName} TO ${appRole}`,
      );
      await dbClient.query(`GRANT USAGE ON SCHEMA public TO ${appRole}`);
      await dbClient.query(`REVOKE CREATE ON SCHEMA public FROM ${appRole}`);

      await dbClient.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC`,
      );
      await dbClient.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC`,
      );
      await dbClient.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC`,
      );
      await dbClient.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${appRole}`,
      );
      await dbClient.query(
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${appRole}`,
      );
      await dbClient.query(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${appRole}`,
      );
      await dbClient.query(
        `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${appRole}`,
      );
      console.log(
        `  [*] Hardened ${dbName}: PUBLIC revoked, ${appRole} restricted to DML-only`,
      );
    } else {
      console.log(
        `  [*] Hardened ${dbName}: PUBLIC revoked, restricted to ${migratorRole} only`,
      );
    }
  } finally {
    await dbClient.end();
  }
}

function buildPostgresUrl(user, password, database) {
  return `postgresql://${user}:${password}@${PG_HOST}:${PG_PORT}/${database}?schema=public`;
}

function writeEnvFile(filename, content) {
  const fullPath = path.join(ROOT_DIR, filename);
  fs.writeFileSync(fullPath, content, { encoding: "utf8", mode: 0o600 });
  console.log(`  [+] Wrote gitignored local file: ${filename}`);
}

async function main() {
  console.log("==============================================================");
  console.log(" MediSphere STEP 03 — Secure Local PostgreSQL 19 Provisioning");
  console.log("==============================================================");
  console.log(`Target PostgreSQL endpoint: ${PG_HOST}:${PG_PORT}`);
  console.log("Scope: ONLY MediSphere databases & roles will be created/updated.");
  console.log("Admin credentials are used in-memory only and never saved or printed.\n");

  const adminUser = await promptVisible("PostgreSQL administrator user", "postgres");
  let adminPassword = await promptHiddenPassword(
    `Password for PostgreSQL administrator '${adminUser}' (hidden)`,
  );

  if (!adminPassword) {
    throw new Error("Administrator password cannot be empty.");
  }

  const passwords = {
    devMigrator: generateStrongPassword(),
    devApp: generateStrongPassword(),
    testMigrator: generateStrongPassword(),
    testApp: generateStrongPassword(),
  };

  const adminClient = new Client({
    host: PG_HOST,
    port: PG_PORT,
    user: adminUser,
    password: adminPassword,
    database: "postgres",
    connectionTimeoutMillis: 5000,
  });

  try {
    console.log("\n1. Connecting to local PostgreSQL maintenance database...");
    await adminClient.connect();

    const versionRes = await adminClient.query("SHOW server_version");
    console.log(
      `  [ok] Connected to PostgreSQL ${versionRes.rows[0]?.server_version ?? "unknown"}`,
    );

    console.log("\n2. Provisioning four least-privilege SCRAM-SHA-256 roles...");
    await ensureRole(adminClient, ROLES.devMigrator, passwords.devMigrator, "60s");
    await ensureRole(adminClient, ROLES.devApp, passwords.devApp, "10s");
    await ensureRole(adminClient, ROLES.testMigrator, passwords.testMigrator, "60s");
    await ensureRole(adminClient, ROLES.testApp, passwords.testApp, "10s");

    console.log("\n3. Provisioning three isolated MediSphere databases...");
    await ensureDatabase(adminClient, DATABASES.dev, ROLES.devMigrator);
    await ensureDatabase(adminClient, DATABASES.shadow, ROLES.devMigrator);
    await ensureDatabase(adminClient, DATABASES.test, ROLES.testMigrator);

    console.log("\n4. Revoking PUBLIC privileges & configuring schema grants...");
    await configureDatabaseSchemaPrivileges({
      adminUser,
      adminPassword,
      dbName: DATABASES.dev,
      migratorRole: ROLES.devMigrator,
      appRole: ROLES.devApp,
    });
    await configureDatabaseSchemaPrivileges({
      adminUser,
      adminPassword,
      dbName: DATABASES.shadow,
      migratorRole: ROLES.devMigrator,
      appRole: null,
    });
    await configureDatabaseSchemaPrivileges({
      adminUser,
      adminPassword,
      dbName: DATABASES.test,
      migratorRole: ROLES.testMigrator,
      appRole: ROLES.testApp,
    });

    console.log("\n5. Writing separated local environment files (gitignored)...");

    const devRuntimeUrl = buildPostgresUrl(
      ROLES.devApp,
      passwords.devApp,
      DATABASES.dev,
    );
    const devMigratorUrl = buildPostgresUrl(
      ROLES.devMigrator,
      passwords.devMigrator,
      DATABASES.dev,
    );
    const shadowMigratorUrl = buildPostgresUrl(
      ROLES.devMigrator,
      passwords.devMigrator,
      DATABASES.shadow,
    );
    const testRuntimeUrl = buildPostgresUrl(
      ROLES.testApp,
      passwords.testApp,
      DATABASES.test,
    );
    const testMigratorUrl = buildPostgresUrl(
      ROLES.testMigrator,
      passwords.testMigrator,
      DATABASES.test,
    );

    const localAuthSecret = generateAuthSecret();

    writeEnvFile(
      ".env.local",
      [
        "# MediSphere Local Runtime Environment (Next.js runtime ONLY)",
        "# Contains restricted application role credentials ONLY — never migration or admin credentials.",
        "APP_ENV=development",
        "APP_NAME=MediSphere",
        "APP_URL=http://localhost:3000",
        "NEXT_PUBLIC_APP_NAME=MediSphere",
        "NEXT_PUBLIC_APP_URL=http://localhost:3000",
        "APP_TIMEZONE=Asia/Dhaka",
        "APP_DEFAULT_CURRENCY=BDT",
        "LOG_LEVEL=info",
        "",
        `DATABASE_URL=${devRuntimeUrl}`,
        "DB_POOL_MAX=10",
        "DB_CONNECT_TIMEOUT_MS=5000",
        "DB_STATEMENT_TIMEOUT_MS=10000",
        "DB_IDLE_TIMEOUT_MS=30000",
        "",
        `AUTH_SECRET=${localAuthSecret}`,
        "",
        "# Fail-closed safety kill switches",
        "CLINICAL_AI_ENABLED=false",
        "LIVE_MEDICAL_SERVICES_ENABLED=false",
        "LIVE_PAYMENTS_ENABLED=false",
        "BKASH_LIVE_ENABLED=false",
        "SSLCOMMERZ_LIVE_ENABLED=false",
        "",
      ].join("\n"),
    );

    writeEnvFile(
      ".env.prisma",
      [
        "# MediSphere Prisma CLI Migration Environment (NOT loaded by Next.js runtime)",
        `DIRECT_DATABASE_URL=${devMigratorUrl}`,
        `SHADOW_DATABASE_URL=${shadowMigratorUrl}`,
        "",
      ].join("\n"),
    );

    writeEnvFile(
      ".env.test.local",
      [
        "# MediSphere Automated Test Environment (NOT loaded by Next.js dev/build)",
        `TEST_DATABASE_URL=${testRuntimeUrl}`,
        `TEST_DIRECT_DATABASE_URL=${testMigratorUrl}`,
        "",
      ].join("\n"),
    );

    console.log("\n[SUCCESS] MediSphere PostgreSQL provisioning completed cleanly.");
    console.log("Next step: return to the agent to run migrations and RLS verification tests.");
  } finally {
    // Clear sensitive references from memory
    adminPassword = "";
    passwords.devMigrator = "";
    passwords.devApp = "";
    passwords.testMigrator = "";
    passwords.testApp = "";
    await adminClient.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error("\n[ERROR] Provisioning failed:", error.message);
  process.exitCode = 1;
});

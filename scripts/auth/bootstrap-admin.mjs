#!/usr/bin/env node
/**
 * MediSphere Secure Local Operator Administrator Bootstrap CLI (TASK 09)
 *
 * Security Guarantees:
 * - Requires explicit `--confirm-local-operator` flag AND interactive TTY confirmation.
 * - Never hardcodes default administrator emails or passwords.
 * - Never callable over HTTP or public registration.
 * - Enforces `mfaEnforced = true` on any bootstrapped administrator (admin APIs remain
 *   blocked until the operator enrolls and verifies TOTP MFA).
 * - Records an immutable `PLATFORM_ADMIN_BOOTSTRAPPED` audit + security event.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const { Client } = pg;

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const ALLOWED_ROLES = new Set([
  "SUPER_ADMIN",
  "PLATFORM_ADMIN",
  "COMPLIANCE_ADMIN",
  "FINANCE_ADMIN",
  "SUPPORT_AGENT",
  "CONTENT_MODERATOR",
]);

function promptLine(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(`${question}: `, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  if (!process.argv.includes("--confirm-local-operator")) {
    console.error(
      "[BLOCKED] Explicit local operator authorization required. Re-run with `--confirm-local-operator`.",
    );
    process.exit(1);
  }

  if (!process.stdin.isTTY) {
    console.error(
      "[BLOCKED] Interactive local terminal required for administrator bootstrap.",
    );
    process.exit(1);
  }

  const envPath = path.join(ROOT_DIR, ".env.local");
  if (!fs.existsSync(envPath)) {
    console.error("[ERROR] Missing .env.local runtime configuration.");
    process.exit(1);
  }

  const parsedEnv = dotenv.parse(fs.readFileSync(envPath, "utf8"));
  const databaseUrl = parsedEnv.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("[ERROR] DATABASE_URL is not configured in .env.local.");
    process.exit(1);
  }

  console.log("==============================================================");
  console.log(" MediSphere Local Operator — Platform Administrator Bootstrap");
  console.log("==============================================================");
  console.log(
    "This tool elevates an EXISTING, EMAIL-VERIFIED, ACTIVE MediSphere user",
  );
  console.log(
    "to a platform administration role and enforces MFA (`mfa_enforced = true`).\n",
  );

  const email = (await promptLine("Existing verified user email")).toLowerCase();
  const role = (
    await promptLine(
      "Platform role (SUPER_ADMIN | COMPLIANCE_ADMIN | FINANCE_ADMIN | SUPPORT_AGENT | CONTENT_MODERATOR)",
    )
  ).toUpperCase();

  if (!ALLOWED_ROLES.has(role)) {
    console.error(`[ERROR] Invalid platform role: ${role}`);
    process.exit(1);
  }

  const confirmation = await promptLine('Type "BOOTSTRAP ADMIN" to authorize');
  if (confirmation !== "BOOTSTRAP ADMIN") {
    console.error("[ABORTED] Confirmation phrase did not match.");
    process.exit(1);
  }

  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5_000,
  });

  await client.connect();
  try {
    const userRes = await client.query(
      `SELECT id, email_verified, account_status FROM public.users WHERE lower(email) = lower($1)`,
      [email],
    );

    const target = userRes.rows[0];
    if (!target) {
      throw new Error(
        "No user found with that email. Register and verify email first before elevating.",
      );
    }
    if (!target.email_verified) {
      throw new Error("Target user email must be verified before admin bootstrap.");
    }
    if (target.account_status !== "ACTIVE") {
      throw new Error("Target user account must be ACTIVE.");
    }

    const requestId = `bootstrap-${crypto.randomUUID()}`;

    await client.query("BEGIN");
    await client.query(
      `SELECT
         set_config('app.actor_user_id', $1, true),
         set_config('app.organization_id', '', true),
         set_config('app.actor_scope', 'SYSTEM', true),
         set_config('app.request_id', $2, true)`,
      [target.id, requestId],
    );

    await client.query(
      `UPDATE public.users
       SET platform_role = $1::"PlatformAdminRole", mfa_enforced = true, updated_at = NOW()
       WHERE id = $2::uuid`,
      [role, target.id],
    );

    await client.query(
      `INSERT INTO public.platform_role_assignments (user_id, role, granted_by_user_id, reason, revoked_at)
       VALUES ($1::uuid, $2::"PlatformAdminRole", NULL, 'Local operator CLI bootstrap', NULL)
       ON CONFLICT (user_id, role)
       DO UPDATE SET revoked_at = NULL, reason = 'Local operator CLI bootstrap'`,
      [target.id, role],
    );

    await client.query(
      `INSERT INTO public.security_events (user_id, event_type, severity, request_id, metadata)
       VALUES ($1::uuid, 'PLATFORM_ADMIN_BOOTSTRAPPED', 'CRITICAL', $2, $3::jsonb)`,
      [target.id, requestId, JSON.stringify({ role, mfaEnforced: true })],
    );

    await client.query(
      `INSERT INTO public.audit_events
         (category, action, actor_user_id, actor_scope, tenant_id, target_type, target_id, request_id, metadata)
       VALUES
         ('ADMINISTRATION', 'PLATFORM_ADMIN_BOOTSTRAPPED', $1::uuid, 'SYSTEM', NULL, 'user_identity', $1, $2, $3::jsonb)`,
      [target.id, requestId, JSON.stringify({ role, mfaEnforced: true })],
    );

    await client.query("COMMIT");

    console.log(
      `\n[SUCCESS] Promoted user (${target.id}) to ${role} with MFA enforced.`,
    );
    console.log(
      "Reminder: privileged admin endpoints remain denied until the user enrolls and verifies TOTP MFA.",
    );
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("[BOOTSTRAP FAILED]", error.message);
  process.exitCode = 1;
});

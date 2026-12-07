#!/usr/bin/env node
/**
 * MediSphere Browser Bundle Secret Isolation Verifier (TASK 03 / PART C)
 *
 * Scans compiled Next.js client assets under `.next/static/` after `next build`
 * to prove that server environment variables, database credentials, role names,
 * and private configuration markers never enter the browser JavaScript bundle.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const STATIC_DIR = path.join(ROOT_DIR, ".next", "static");

const FORBIDDEN_CLIENT_MARKERS = [
  { name: "DATABASE_URL env reference", regex: /\bDATABASE_URL\b/ },
  { name: "DIRECT_DATABASE_URL env reference", regex: /\bDIRECT_DATABASE_URL\b/ },
  { name: "SHADOW_DATABASE_URL env reference", regex: /\bSHADOW_DATABASE_URL\b/ },
  { name: "TEST_DATABASE_URL env reference", regex: /\bTEST_DATABASE_URL\b/ },
  { name: "AUTH_SECRET env reference", regex: /\bAUTH_SECRET\b/ },
  { name: "BETTER_AUTH_SECRET env reference", regex: /\bBETTER_AUTH_SECRET\b/ },
  { name: "GOOGLE_CLIENT_SECRET env reference", regex: /\bGOOGLE_CLIENT_SECRET\b/ },
  { name: "SMTP_PASSWORD env reference", regex: /\bSMTP_PASSWORD\b/ },
  { name: "PostgreSQL URI", regex: /postgres(?:ql)?:\/\//i },
  { name: "Provisioned DB role name", regex: /medisphere_(?:dev|test)_(?:app|migrator)/i },
  { name: "bKash secret key name", regex: /\bBKASH_APP_SECRET\b|\bBKASH_WEBHOOK_SECRET\b/ },
  { name: "SSLCOMMERZ secret key name", regex: /\bSSLCOMMERZ_STORE_PASSWORD\b|\bSSLCOMMERZ_IPN_SECRET\b/ },
];

function collectRuntimeSecretValues() {
  const envLocalPath = path.join(ROOT_DIR, ".env.local");
  if (!fs.existsSync(envLocalPath)) return [];
  const parsed = dotenv.parse(fs.readFileSync(envLocalPath, "utf8"));
  const secretKeys = [
    "AUTH_SECRET",
    "DATABASE_URL",
    "GOOGLE_CLIENT_SECRET",
    "SMTP_PASSWORD",
    "BKASH_APP_SECRET",
    "SSLCOMMERZ_STORE_PASSWORD",
  ];
  const values = [];
  for (const key of secretKeys) {
    const val = parsed[key]?.trim();
    if (val && val.length >= 12) {
      values.push({ key, value: val });
    }
  }
  return values;
}

function collectFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, out);
    } else if (/\.(js|mjs|cjs|css|json|txt)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(STATIC_DIR)) {
    console.error(
      "[BUNDLE CHECK FAILED] .next/static not found. Run `npm.cmd run build` first.",
    );
    process.exit(1);
  }

  const files = collectFiles(STATIC_DIR);
  const runtimeSecrets = collectRuntimeSecretValues();
  const violations = [];

  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT_DIR, file).replaceAll("\\", "/");
    for (const marker of FORBIDDEN_CLIENT_MARKERS) {
      if (marker.regex.test(content)) {
        violations.push({ file: rel, marker: marker.name });
      }
    }
    for (const secret of runtimeSecrets) {
      if (content.includes(secret.value)) {
        violations.push({
          file: rel,
          marker: `LEAKED RUNTIME SECRET VALUE (${secret.key})`,
        });
      }
    }
  }

  if (violations.length > 0) {
    console.error("[BUNDLE CHECK FAILED] Server secret markers detected in client bundle:");
    for (const v of violations) {
      console.error(`  - ${v.file}: ${v.marker}`);
    }
    process.exit(1);
  }

  console.log(
    `[BUNDLE CHECK PASSED] Scanned ${files.length} browser static assets under .next/static; 0 server secret markers found.`,
  );
}

main();

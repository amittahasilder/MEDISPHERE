#!/usr/bin/env node
/**
 * MediSphere Local Secret & Privacy Scanner (PART C)
 *
 * Inspects staged files (`--staged`) or all tracked/candidate workspace files
 * before every commit and push to block:
 * - Forbidden environment, key, certificate, database dump, or log files
 * - Real credentials, database URIs with passwords, GitHub/API/payment tokens,
 *   private key blocks, or accidentally committed secrets.
 *
 * Allowed: sanitized `.env.example` containing placeholders only.
 * Never bypass failures from this script.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const STAGED_ONLY = process.argv.includes("--staged");

const FORBIDDEN_FILE_PATTERNS = [
  {
    name: "Real environment file",
    test: (filePath) => {
      const base = path.basename(filePath);
      if (base === ".env.example") return false;
      return base === ".env" || base.startsWith(".env.");
    },
  },
  {
    name: "Private key or certificate",
    test: (filePath) =>
      /\.(pem|key|p12|pfx|jks|keystore)$/i.test(filePath) ||
      /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i.test(filePath),
  },
  {
    name: "Database dump or backup file",
    test: (filePath) =>
      /\.(dump|bak|sqlite|sqlite3|sql\.gz|pgdump)$/i.test(filePath),
  },
  {
    name: "Local log or sensitive test artifact",
    test: (filePath) =>
      /\.log$/i.test(filePath) ||
      /^(node_modules|\.next|coverage|playwright-report|test-results)\//.test(
        filePath,
      ),
  },
];

// Files permitted to contain clearly synthetic placeholder URIs/tokens for automated security tests & templates
const SYNTHETIC_TEST_AND_DOC_FILES = new Set([
  ".env.example",
  "prisma.config.ts",
  "tests/unit/env.test.ts",
  "tests/unit/feature-flags.test.ts",
  "tests/unit/health-route.test.ts",
  "tests/unit/security-and-subscriptions.test.ts",
  "scripts/security/secret-scan.mjs",
]);

const CONTENT_SECRET_RULES = [
  {
    name: "Private key header",
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  },
  {
    name: "GitHub token",
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  },
  {
    name: "AWS Access Key ID",
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    name: "Stripe live key",
    regex: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g,
  },
  {
    name: "PostgreSQL URI with embedded credentials",
    regex: /\bpostgres(?:ql)?:\/\/[^/\s:@]+:([^/\s@]+)@[^/\s]+/gi,
    ignoreMatch: (match, filePath) => {
      if (SYNTHETIC_TEST_AND_DOC_FILES.has(filePath)) return true;
      // Allow JS template interpolations (${var}) and explicit non-secret placeholders
      return /:(?:\$\{[A-Za-z0-9_.]+\}|CHANGE_ME|unconfigured|ci_ephemeral_[a-z_]+)@/i.test(
        match,
      );
    },
  },
  {
    name: "Hardcoded AUTH_SECRET value",
    regex: /\bAUTH_SECRET\s*=\s*([^\s#`'",;]+)/g,
    ignoreMatch: (match, filePath) => {
      if (SYNTHETIC_TEST_AND_DOC_FILES.has(filePath)) return true;
      return /=\s*(?:\$\{[A-Za-z0-9_.]+\}|CHANGE_ME|ci_synthetic_auth_secret_[a-z0-9_]+)$/i.test(
        match,
      );
    },
  },
  {
    name: "Live payment or auth provider credential assignment",
    regex:
      /\b(?:BKASH_APP_SECRET|BKASH_PASSWORD|BKASH_WEBHOOK_SECRET|SSLCOMMERZ_STORE_PASSWORD|SSLCOMMERZ_IPN_SECRET|GOOGLE_CLIENT_SECRET|SMTP_PASSWORD)\s*=\s*([^\s#`'",;]+)/g,
    ignoreMatch: (_match, filePath) =>
      SYNTHETIC_TEST_AND_DOC_FILES.has(filePath),
  },
  {
    name: "Live clinical/payment safety flag enabled in repo file",
    regex:
      /^(?:CLINICAL_AI_ENABLED|LIVE_MEDICAL_SERVICES_ENABLED|LIVE_PAYMENTS_ENABLED|BKASH_LIVE_ENABLED|SSLCOMMERZ_LIVE_ENABLED)\s*=\s*true\b/gim,
    ignoreMatch: (_match, filePath) =>
      SYNTHETIC_TEST_AND_DOC_FILES.has(filePath),
  },
];

function getFilesToScan() {
  if (STAGED_ONLY) {
    const out = execFileSync(
      "git",
      ["diff", "--cached", "--name-only", "--diff-filter=ACMR"],
      { cwd: ROOT_DIR, encoding: "utf8" },
    );
    return out
      .split(/\r?\n/)
      .map((line) => line.trim().replaceAll("\\", "/"))
      .filter(Boolean);
  }

  // Scan all tracked + untracked non-ignored files
  const out = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: ROOT_DIR, encoding: "utf8" },
  );
  return out
    .split(/\r?\n/)
    .map((line) => line.trim().replaceAll("\\", "/"))
    .filter(Boolean);
}

function isBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function main() {
  const files = getFilesToScan();
  const findings = [];

  for (const relPath of files) {
    for (const rule of FORBIDDEN_FILE_PATTERNS) {
      if (rule.test(relPath)) {
        findings.push({
          file: relPath,
          line: 0,
          rule: `FORBIDDEN FILE: ${rule.name}`,
        });
      }
    }

    if (relPath === "package-lock.json") {
      continue;
    }

    const absPath = path.join(ROOT_DIR, relPath);
    if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
      continue;
    }

    const buf = fs.readFileSync(absPath);
    if (isBinaryBuffer(buf)) {
      continue;
    }

    const content = buf.toString("utf8");
    const lines = content.split(/\r?\n/);

    for (const rule of CONTENT_SECRET_RULES) {
      for (let idx = 0; idx < lines.length; idx += 1) {
        const line = lines[idx] ?? "";
        rule.regex.lastIndex = 0;
        let match;
        while ((match = rule.regex.exec(line)) !== null) {
          if (rule.ignoreMatch && rule.ignoreMatch(match[0], relPath)) {
            continue;
          }
          findings.push({
            file: relPath,
            line: idx + 1,
            rule: rule.name,
          });
        }
      }
    }
  }

  // Also verify sensitive env files are NOT tracked in Git index
  const trackedSensitive = execFileSync(
    "git",
    ["ls-files", ".env", ".env.local", ".env.prisma", ".env.test.local"],
    { cwd: ROOT_DIR, encoding: "utf8" },
  )
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const tracked of trackedSensitive) {
    findings.push({
      file: tracked,
      line: 0,
      rule: "CRITICAL: Sensitive environment file is tracked by Git!",
    });
  }

  if (findings.length > 0) {
    console.error("[SECRET SCAN FAILED] Potential sensitive files or secrets detected:");
    for (const f of findings) {
      const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
      console.error(`  - ${loc} -> ${f.rule}`);
    }
    process.exit(1);
  }

  console.log(
    `[SECRET SCAN PASSED] Scanned ${files.length} ${STAGED_ONLY ? "staged" : "workspace"} files; 0 secrets or forbidden files detected.`,
  );
}

main();

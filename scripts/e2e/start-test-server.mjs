#!/usr/bin/env node
/**
 * Isolated Playwright E2E Next.js server launcher.
 * Strictly binds to `TEST_DATABASE_URL` (`medisphere_test`) from `.env.test.local`
 * and NEVER touches `medisphere_dev`.
 */

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const rootDir = process.cwd();
const testEnvPath = path.resolve(rootDir, ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: true });
}

const port = process.env.E2E_PORT ?? "3106";
const appUrl = `http://127.0.0.1:${port}`;
const testDbUrl = process.env.TEST_DATABASE_URL?.trim();

if (!testDbUrl || !testDbUrl.includes("medisphere_test")) {
  console.error(
    "[E2E SERVER ABORTED] TEST_DATABASE_URL must point to medisphere_test.",
  );
  process.exit(1);
}

const isProdSandboxBlockMode = process.env.E2E_MODE === "production";

const childEnv = {
  ...process.env,
  NODE_ENV: isProdSandboxBlockMode ? "production" : "development",
  APP_ENV: isProdSandboxBlockMode ? "production" : "test",
  APP_URL: appUrl,
  PORT: port,
  HOSTNAME: "127.0.0.1",
  DATABASE_URL: testDbUrl,
  // Explicitly strip migration credentials from runtime env
  DIRECT_DATABASE_URL: "",
  SHADOW_DATABASE_URL: "",
  AUTH_SECRET:
    process.env.AUTH_SECRET || crypto.randomBytes(32).toString("hex"),
  CLINICAL_AI_ENABLED: "false",
  LIVE_MEDICAL_SERVICES_ENABLED: "false",
  LIVE_PAYMENTS_ENABLED: "false",
  BKASH_LIVE_ENABLED: "false",
  SSLCOMMERZ_LIVE_ENABLED: "false",
  SANDBOX_PAYMENTS_ENABLED: isProdSandboxBlockMode ? "false" : "true",
};

const isWin = process.platform === "win32";
const nextCmd = isWin ? "npx.cmd" : "npx";
const nextArgs = isProdSandboxBlockMode
  ? ["next", "start", "-H", "127.0.0.1", "-p", port]
  : ["next", "dev", "-H", "127.0.0.1", "-p", port];

const child = spawn(nextCmd, nextArgs, {
  cwd: rootDir,
  env: childEnv,
  stdio: "inherit",
  shell: isWin,
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    child.kill(sig);
  });
}

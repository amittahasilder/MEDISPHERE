#!/usr/bin/env node
/**
 * Applies versioned Prisma migrations to `medisphere_test` using `medisphere_test_migrator`
 * credentials from `.env.test.local` (never touching `medisphere_dev` or unrelated DBs).
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const testEnvPath = path.join(ROOT_DIR, ".env.test.local");
if (!fs.existsSync(testEnvPath)) {
  console.error(
    "[ERROR] Missing .env.test.local. Run `node scripts/db/provision-local.mjs` first.",
  );
  process.exit(1);
}

const isWindows = process.platform === "win32";
const result = spawnSync(
  isWindows ? "npx.cmd" : "npx",
  ["prisma", "migrate", "deploy"],
  {
    cwd: ROOT_DIR,
    stdio: "inherit",
    shell: isWindows,
    env: {
      ...process.env,
      PRISMA_TARGET: "test",
    },
  },
);

process.exit(result.status ?? 1);

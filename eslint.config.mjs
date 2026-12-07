import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "src/generated/**",
    "next-env.d.ts",
  ]),
  {
    files: ["src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/modules/*/*"],
              message:
                "Cross-module imports must use the module public entrypoint (@/modules/<module>), not internal files.",
            },
          ],
        },
      ],
    },
  },
  {
    // Allow internal relative imports inside each module; only external `@/modules/*/*` deep imports are blocked
    files: ["src/platform/config/public-env.ts", "src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/platform/config/env",
              message:
                "Client/shared UI files must never import server-only environment configuration.",
            },
            {
              name: "@/platform/db/prisma",
              message:
                "Client/shared UI files must never import database clients.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;

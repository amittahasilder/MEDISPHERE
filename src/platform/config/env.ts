import "server-only";
import { z } from "zod";

const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalPostgresUrl = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z
    .string()
    .trim()
    .refine(
      (value) =>
        value.startsWith("postgresql://") || value.startsWith("postgres://"),
      {
        message: "Must be a valid PostgreSQL connection URL",
      },
    )
    .optional(),
);

const optionalHttpUrl = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z
    .string()
    .trim()
    .url("Must be a valid URL")
    .refine(
      (value) => value.startsWith("https://") || value.startsWith("http://"),
      {
        message: "Must use http:// or https:// protocol",
      },
    )
    .optional(),
);

const optionalAuthSecret = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z
    .string()
    .trim()
    .min(32, "AUTH_SECRET must be at least 32 characters when configured")
    .optional(),
);

function boundedIntEnv(
  defaultValue: number,
  min: number,
  max: number,
  label: string,
) {
  return z.preprocess(
    (value) => {
      if (value === undefined || value === null) return defaultValue;
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed === "") return defaultValue;
        if (!/^\d+$/.test(trimmed)) return value;
        return Number.parseInt(trimmed, 10);
      }
      return value;
    },
    z
      .number({ error: `${label} must be an integer` })
      .int(`${label} must be an integer`)
      .min(min, `${label} must be at least ${min}`)
      .max(max, `${label} must be at most ${max}`),
  );
}

/**
 * Strict fail-closed boolean parser.
 * Only explicit `"true"` or `"false"` (or unset/empty -> false) are valid.
 * Ambiguous values such as `"1"`, `"yes"`, or `"on"` fail validation.
 */
const failClosedBooleanFlag = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return false;
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "" || normalized === "false") return false;
      if (normalized === "true") return true;
    }
    return value;
  },
  z.boolean({
    error: 'Boolean flag must be explicitly "true" or "false"',
  }),
);

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    APP_ENV: z
      .enum(["development", "test", "staging", "production"])
      .default("development"),
    APP_NAME: z.string().trim().min(1).default("MediSphere"),
    APP_URL: z.string().trim().url().default("http://localhost:3000"),
    APP_TIMEZONE: z.string().trim().min(1).default("Asia/Dhaka"),
    APP_DEFAULT_CURRENCY: z.literal("BDT").default("BDT"),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),

    // Database configuration (strictly separated runtime vs CLI migration vs test URLs)
    DATABASE_URL: optionalPostgresUrl,
    DIRECT_DATABASE_URL: optionalPostgresUrl,
    SHADOW_DATABASE_URL: optionalPostgresUrl,
    TEST_DATABASE_URL: optionalPostgresUrl,

    // Connection pool & timeout safety limits
    DB_POOL_MAX: boundedIntEnv(10, 1, 50, "DB_POOL_MAX"),
    DB_CONNECT_TIMEOUT_MS: boundedIntEnv(
      5_000,
      500,
      30_000,
      "DB_CONNECT_TIMEOUT_MS",
    ),
    DB_STATEMENT_TIMEOUT_MS: boundedIntEnv(
      10_000,
      1_000,
      120_000,
      "DB_STATEMENT_TIMEOUT_MS",
    ),
    DB_IDLE_TIMEOUT_MS: boundedIntEnv(
      30_000,
      1_000,
      300_000,
      "DB_IDLE_TIMEOUT_MS",
    ),

    // Auth secret (enforced once authentication activates in STEP 04)
    AUTH_SECRET: optionalAuthSecret,

    // Fail-closed feature & safety kill switches
    CLINICAL_AI_ENABLED: failClosedBooleanFlag,
    LIVE_MEDICAL_SERVICES_ENABLED: failClosedBooleanFlag,
    LIVE_PAYMENTS_ENABLED: failClosedBooleanFlag,
    BKASH_LIVE_ENABLED: failClosedBooleanFlag,
    SSLCOMMERZ_LIVE_ENABLED: failClosedBooleanFlag,

    // Payment provider credentials (must remain empty until formally verified)
    BKASH_BASE_URL: optionalHttpUrl,
    BKASH_APP_KEY: optionalNonEmptyString,
    BKASH_APP_SECRET: optionalNonEmptyString,
    BKASH_USERNAME: optionalNonEmptyString,
    BKASH_PASSWORD: optionalNonEmptyString,
    BKASH_WEBHOOK_SECRET: optionalNonEmptyString,

    SSLCOMMERZ_BASE_URL: optionalHttpUrl,
    SSLCOMMERZ_STORE_ID: optionalNonEmptyString,
    SSLCOMMERZ_STORE_PASSWORD: optionalNonEmptyString,
    SSLCOMMERZ_IPN_SECRET: optionalNonEmptyString,
  })
  .superRefine((env, ctx) => {
    // Guard against accidentally reusing migration credentials as runtime credentials
    if (
      env.DATABASE_URL &&
      env.DIRECT_DATABASE_URL &&
      env.DATABASE_URL === env.DIRECT_DATABASE_URL
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message:
          "DATABASE_URL must not reuse DIRECT_DATABASE_URL migration credentials",
      });
    }

    if (
      env.DATABASE_URL &&
      env.SHADOW_DATABASE_URL &&
      env.DATABASE_URL === env.SHADOW_DATABASE_URL
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message:
          "DATABASE_URL must not point to SHADOW_DATABASE_URL",
      });
    }

    if (
      env.DIRECT_DATABASE_URL &&
      env.SHADOW_DATABASE_URL &&
      env.DIRECT_DATABASE_URL === env.SHADOW_DATABASE_URL
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["SHADOW_DATABASE_URL"],
        message:
          "SHADOW_DATABASE_URL must reference a dedicated shadow database distinct from DIRECT_DATABASE_URL",
      });
    }

    if (env.BKASH_LIVE_ENABLED) {
      if (!env.LIVE_PAYMENTS_ENABLED) {
        ctx.addIssue({
          code: "custom",
          path: ["BKASH_LIVE_ENABLED"],
          message:
            "BKASH_LIVE_ENABLED cannot be true while LIVE_PAYMENTS_ENABLED is false",
        });
      }

      const requiredBkashKeys = [
        "BKASH_BASE_URL",
        "BKASH_APP_KEY",
        "BKASH_APP_SECRET",
        "BKASH_USERNAME",
        "BKASH_PASSWORD",
        "BKASH_WEBHOOK_SECRET",
      ] as const;

      for (const key of requiredBkashKeys) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${key} is required when BKASH_LIVE_ENABLED is true`,
          });
        }
      }
    }

    if (env.SSLCOMMERZ_LIVE_ENABLED) {
      if (!env.LIVE_PAYMENTS_ENABLED) {
        ctx.addIssue({
          code: "custom",
          path: ["SSLCOMMERZ_LIVE_ENABLED"],
          message:
            "SSLCOMMERZ_LIVE_ENABLED cannot be true while LIVE_PAYMENTS_ENABLED is false",
        });
      }

      const requiredSslKeys = [
        "SSLCOMMERZ_BASE_URL",
        "SSLCOMMERZ_STORE_ID",
        "SSLCOMMERZ_STORE_PASSWORD",
        "SSLCOMMERZ_IPN_SECRET",
      ] as const;

      for (const key of requiredSslKeys) {
        if (!env[key]) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: `${key} is required when SSLCOMMERZ_LIVE_ENABLED is true`,
          });
        }
      }
    }

    if (env.LIVE_PAYMENTS_ENABLED) {
      if (!env.DATABASE_URL) {
        ctx.addIssue({
          code: "custom",
          path: ["DATABASE_URL"],
          message: "DATABASE_URL is required when LIVE_PAYMENTS_ENABLED is true",
        });
      }
      if (!env.BKASH_LIVE_ENABLED && !env.SSLCOMMERZ_LIVE_ENABLED) {
        ctx.addIssue({
          code: "custom",
          path: ["LIVE_PAYMENTS_ENABLED"],
          message:
            "LIVE_PAYMENTS_ENABLED requires at least one verified live payment provider",
        });
      }
    }
  });

export type ServerEnv = Readonly<z.infer<typeof serverEnvSchema>>;

export class EnvValidationError extends Error {
  public readonly issues: ReadonlyArray<{ path: string; message: string }>;

  constructor(issues: ReadonlyArray<{ path: string; message: string }>) {
    const summary = issues
      .map((issue) => `${issue.path}: ${issue.message}`)
      .join("; ");
    super(`Invalid server environment configuration: ${summary}`);
    this.name = "EnvValidationError";
    this.issues = issues;
  }
}

/**
 * Parses and validates server environment variables without ever echoing raw values.
 */
export function parseServerEnv(
  raw: Record<string, string | undefined>,
): ServerEnv {
  const input: Record<string, string | undefined> = {
    NODE_ENV: raw.NODE_ENV || undefined,
    APP_ENV: raw.APP_ENV || undefined,
    APP_NAME: raw.APP_NAME || undefined,
    APP_URL: raw.APP_URL || undefined,
    APP_TIMEZONE: raw.APP_TIMEZONE || undefined,
    APP_DEFAULT_CURRENCY: raw.APP_DEFAULT_CURRENCY || undefined,
    LOG_LEVEL: raw.LOG_LEVEL || undefined,
    DATABASE_URL: raw.DATABASE_URL,
    DIRECT_DATABASE_URL: raw.DIRECT_DATABASE_URL,
    SHADOW_DATABASE_URL: raw.SHADOW_DATABASE_URL,
    TEST_DATABASE_URL: raw.TEST_DATABASE_URL,
    DB_POOL_MAX: raw.DB_POOL_MAX,
    DB_CONNECT_TIMEOUT_MS: raw.DB_CONNECT_TIMEOUT_MS,
    DB_STATEMENT_TIMEOUT_MS: raw.DB_STATEMENT_TIMEOUT_MS,
    DB_IDLE_TIMEOUT_MS: raw.DB_IDLE_TIMEOUT_MS,
    AUTH_SECRET: raw.AUTH_SECRET,
    CLINICAL_AI_ENABLED: raw.CLINICAL_AI_ENABLED,
    LIVE_MEDICAL_SERVICES_ENABLED: raw.LIVE_MEDICAL_SERVICES_ENABLED,
    LIVE_PAYMENTS_ENABLED: raw.LIVE_PAYMENTS_ENABLED,
    BKASH_LIVE_ENABLED: raw.BKASH_LIVE_ENABLED,
    SSLCOMMERZ_LIVE_ENABLED: raw.SSLCOMMERZ_LIVE_ENABLED,
    BKASH_BASE_URL: raw.BKASH_BASE_URL,
    BKASH_APP_KEY: raw.BKASH_APP_KEY,
    BKASH_APP_SECRET: raw.BKASH_APP_SECRET,
    BKASH_USERNAME: raw.BKASH_USERNAME,
    BKASH_PASSWORD: raw.BKASH_PASSWORD,
    BKASH_WEBHOOK_SECRET: raw.BKASH_WEBHOOK_SECRET,
    SSLCOMMERZ_BASE_URL: raw.SSLCOMMERZ_BASE_URL,
    SSLCOMMERZ_STORE_ID: raw.SSLCOMMERZ_STORE_ID,
    SSLCOMMERZ_STORE_PASSWORD: raw.SSLCOMMERZ_STORE_PASSWORD,
    SSLCOMMERZ_IPN_SECRET: raw.SSLCOMMERZ_IPN_SECRET,
  };

  const result = serverEnvSchema.safeParse(input);
  if (!result.success) {
    const sanitizedIssues = result.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join(".") : "env",
      message: issue.message,
    }));
    throw new EnvValidationError(sanitizedIssues);
  }

  return Object.freeze(result.data);
}

let cachedServerEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (!cachedServerEnv) {
    cachedServerEnv = parseServerEnv(process.env);
  }
  return cachedServerEnv;
}

export function resetServerEnvCacheForTests(): void {
  cachedServerEnv = null;
}

export function isDatabaseConfigured(env: ServerEnv = getServerEnv()): boolean {
  return Boolean(env.DATABASE_URL);
}

/**
 * Verifies that migration credentials have not leaked into the runtime environment.
 */
export function hasMigrationCredentialsInRuntime(
  env: ServerEnv = getServerEnv(),
): boolean {
  return Boolean(env.DIRECT_DATABASE_URL || env.SHADOW_DATABASE_URL);
}

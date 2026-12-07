import "server-only";
import pino, { type DestinationStream, type Logger } from "pino";
import { getServerEnv } from "@/platform/config/env";

const REDACTED_MARKER = "[REDACTED]";

/**
 * Pino redaction paths covering credentials, auth headers, payment secrets,
 * and healthcare PII/PHI fields so sensitive data never reaches log sinks.
 */
export const LOG_REDACTION_PATHS: readonly string[] = Object.freeze([
  "password",
  "passwordHash",
  "secret",
  "authSecret",
  "token",
  "accessToken",
  "refreshToken",
  "idToken",
  "apiKey",
  "appKey",
  "appSecret",
  "storePassword",
  "webhookSecret",
  "ipnSecret",
  "authorization",
  "cookie",
  "set-cookie",
  "DATABASE_URL",
  "DIRECT_DATABASE_URL",
  "AUTH_SECRET",
  "databaseUrl",
  "connectionString",
  "nid",
  "nationalId",
  "phone",
  "phoneNumber",
  "mobile",
  "email",
  "dateOfBirth",
  "dob",
  "address",
  "diagnosis",
  "prescription",
  "clinicalNotes",
  "medicalHistory",
  "labResult",
  "patientName",
  "bmdcNumber",
  "*.password",
  "*.passwordHash",
  "*.secret",
  "*.token",
  "*.accessToken",
  "*.refreshToken",
  "*.apiKey",
  "*.authorization",
  "*.cookie",
  "*.databaseUrl",
  "*.connectionString",
  "*.nid",
  "*.nationalId",
  "*.phone",
  "*.phoneNumber",
  "*.email",
  "*.diagnosis",
  "*.prescription",
  "*.clinicalNotes",
  "*.medicalHistory",
  "*.patientName",
  "req.headers.authorization",
  "req.headers.cookie",
  "headers.authorization",
  "headers.cookie",
]);

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|apikey|api_key|auth(orization)?|cookie|database_?url|connection_?string|nid|national_?id|phone|mobile|email|dob|date_?of_?birth|diagnosis|prescription|clinical_?note|medical_?history|patient_?name/i;

const CONNECTION_STRING_PATTERN =
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?):\/\/[^\s"']+/gi;

const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;

export function scrubSensitiveString(input: string): string {
  return input
    .replace(CONNECTION_STRING_PATTERN, "[REDACTED_CONNECTION_URI]")
    .replace(BEARER_TOKEN_PATTERN, "Bearer [REDACTED]");
}

/**
 * Deep-sanitizes arbitrary metadata prior to logging or error serialization.
 */
export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return "[MAX_DEPTH_EXCEEDED]";
  }

  if (typeof value === "string") {
    return scrubSensitiveString(value);
  }

  if (
    value === null ||
    value === undefined ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubSensitiveString(value.message),
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForLog(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = REDACTED_MARKER;
      } else {
        out[key] = sanitizeForLog(entry, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

export interface CreateLoggerOptions {
  readonly level?: string;
  readonly bindings?: Record<string, unknown>;
  readonly destination?: DestinationStream;
}

export function createLogger(options: CreateLoggerOptions = {}): Logger {
  let defaultLevel = "info";
  let appEnv = "development";

  try {
    const env = getServerEnv();
    defaultLevel = env.LOG_LEVEL;
    appEnv = env.APP_ENV;
  } catch {
    defaultLevel = process.env.LOG_LEVEL || "info";
    appEnv = process.env.APP_ENV || "development";
  }

  const pinoOptions: pino.LoggerOptions = {
    level: options.level ?? defaultLevel,
    base: {
      service: "medisphere",
      env: appEnv,
      ...(options.bindings ?? {}),
    },
    redact: {
      paths: [...LOG_REDACTION_PATHS],
      censor: REDACTED_MARKER,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  return options.destination
    ? pino(pinoOptions, options.destination)
    : pino(pinoOptions);
}

let rootLogger: Logger | null = null;

export function getLogger(moduleName?: string): Logger {
  if (!rootLogger) {
    rootLogger = createLogger();
  }
  return moduleName ? rootLogger.child({ module: moduleName }) : rootLogger;
}

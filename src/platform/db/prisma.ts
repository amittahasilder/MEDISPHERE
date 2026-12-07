import "server-only";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import {
  getServerEnv,
  hasMigrationCredentialsInRuntime,
  isDatabaseConfigured,
} from "@/platform/config/env";
import { ServiceUnavailableError } from "@/platform/errors";
import { getLogger, sanitizeForLog } from "@/platform/logging";

export type DatabaseReadinessState = "unconfigured" | "ready" | "unavailable";

export interface DatabaseReadinessStatus {
  readonly configured: boolean;
  readonly status: DatabaseReadinessState;
  readonly ready: boolean;
  readonly adapter: "prisma-adapter-pg";
  readonly targetEngine: "postgresql";
  readonly latencyMs?: number;
  readonly detail: string;
}

export interface DatabasePoolConfig {
  readonly max?: number;
  readonly connectionTimeoutMillis?: number;
  readonly idleTimeoutMillis?: number;
  readonly statementTimeoutMillis?: number;
}

export interface ManagedPrismaClient {
  readonly prisma: PrismaClient;
  readonly pool: Pool;
  disconnect(): Promise<void>;
}

/**
 * Creates a dedicated Prisma 7 + pg Pool client for a given PostgreSQL URL
 * with explicit pool bounds, connection timeouts, and query/statement timeouts.
 * Used both by the runtime singleton and isolated integration test harnesses.
 */
export function createManagedPrismaClient(
  connectionString: string,
  options: DatabasePoolConfig = {},
): ManagedPrismaClient {
  const max = options.max ?? 10;
  const connectionTimeoutMillis = options.connectionTimeoutMillis ?? 5_000;
  const idleTimeoutMillis = options.idleTimeoutMillis ?? 30_000;
  const statementTimeoutMillis = options.statementTimeoutMillis ?? 10_000;

  const pool = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis,
    idleTimeoutMillis,
    query_timeout: statementTimeoutMillis,
    allowExitOnIdle: true,
    options: `-c statement_timeout=${statementTimeoutMillis} -c lock_timeout=5000`,
  });

  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  return {
    prisma,
    pool,
    async disconnect(): Promise<void> {
      await prisma.$disconnect();
      await pool.end();
    },
  };
}

interface GlobalPrismaContainer {
  __medisphereManagedDb?: ManagedPrismaClient | undefined;
  __medisphereDbUrlFingerprint?: string | undefined;
}

const globalForPrisma = globalThis as unknown as GlobalPrismaContainer;

function fingerprintUrl(url: string): string {
  // Non-reversible quick change detector solely for dev/test hot-reload invalidation
  let hash = 2166136261;
  for (let i = 0; i < url.length; i += 1) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Lazily instantiates the runtime Prisma 7 client backed by the native `pg` adapter.
 * Strictly reads ONLY `DATABASE_URL` (restricted application role) — NEVER migration URLs.
 */
export function getPrismaClient(): PrismaClient {
  const env = getServerEnv();
  if (!env.DATABASE_URL) {
    throw new ServiceUnavailableError(
      "Database access is unavailable because DATABASE_URL is not configured.",
    );
  }

  if (env.NODE_ENV !== "test" && hasMigrationCredentialsInRuntime(env)) {
    const logger = getLogger("platform.db");
    logger.warn(
      "Migration database environment variables detected in runtime process; runtime Prisma client strictly uses DATABASE_URL only.",
    );
  }

  const fingerprint = fingerprintUrl(env.DATABASE_URL);
  if (
    !globalForPrisma.__medisphereManagedDb ||
    globalForPrisma.__medisphereDbUrlFingerprint !== fingerprint
  ) {
    const managed = createManagedPrismaClient(env.DATABASE_URL, {
      max: env.DB_POOL_MAX,
      connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
      idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
      statementTimeoutMillis: env.DB_STATEMENT_TIMEOUT_MS,
    });

    globalForPrisma.__medisphereManagedDb = managed;
    globalForPrisma.__medisphereDbUrlFingerprint = fingerprint;
  }

  return globalForPrisma.__medisphereManagedDb.prisma;
}

export async function disconnectRuntimePrismaForTests(): Promise<void> {
  if (globalForPrisma.__medisphereManagedDb) {
    const managed = globalForPrisma.__medisphereManagedDb;
    globalForPrisma.__medisphereManagedDb = undefined;
    globalForPrisma.__medisphereDbUrlFingerprint = undefined;
    await managed.disconnect().catch(() => {});
  }
}

/**
 * Synchronous non-probing configuration check retained for lightweight diagnostics.
 */
export function getDatabaseConfigurationStatus(): Omit<
  DatabaseReadinessStatus,
  "latencyMs"
> {
  const env = getServerEnv();
  if (!isDatabaseConfigured(env)) {
    return Object.freeze({
      configured: false,
      status: "unconfigured",
      ready: false,
      adapter: "prisma-adapter-pg",
      targetEngine: "postgresql",
      detail: "DATABASE_URL is not configured in the runtime environment.",
    });
  }

  return Object.freeze({
    configured: true,
    status: "unavailable",
    ready: false,
    adapter: "prisma-adapter-pg",
    targetEngine: "postgresql",
    detail:
      "DATABASE_URL is configured; invoke probeDatabaseReadiness() to verify live connectivity.",
  });
}

/**
 * Executes a bounded, non-destructive `SELECT 1` readiness probe against the
 * configured runtime PostgreSQL database. Never exposes credentials or SQL details.
 */
export async function probeDatabaseReadiness(
  timeoutMs = 2_500,
): Promise<DatabaseReadinessStatus> {
  const env = getServerEnv();
  if (!isDatabaseConfigured(env)) {
    return Object.freeze({
      configured: false,
      status: "unconfigured",
      ready: false,
      adapter: "prisma-adapter-pg",
      targetEngine: "postgresql",
      detail: "DATABASE_URL is not configured in the runtime environment.",
    });
  }

  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const prisma = getPrismaClient();
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error("Database readiness probe timed out"));
      }, timeoutMs);
    });

    await Promise.race([prisma.$queryRaw`SELECT 1`, timeoutPromise]);

    return Object.freeze({
      configured: true,
      status: "ready",
      ready: true,
      adapter: "prisma-adapter-pg",
      targetEngine: "postgresql",
      latencyMs: Date.now() - startedAt,
      detail: "PostgreSQL runtime connection verified.",
    });
  } catch (error) {
    const logger = getLogger("platform.db.health");
    logger.warn(
      { err: sanitizeForLog(error) },
      "Database readiness probe failed",
    );

    return Object.freeze({
      configured: true,
      status: "unavailable",
      ready: false,
      adapter: "prisma-adapter-pg",
      targetEngine: "postgresql",
      latencyMs: Date.now() - startedAt,
      detail: "Database is configured but currently unreachable.",
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

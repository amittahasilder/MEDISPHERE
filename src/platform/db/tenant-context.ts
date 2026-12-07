import "server-only";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { AuthorizationError } from "@/platform/errors";
import type { ActorScope, OrganizationId, UserId } from "@/types/common";

export const POSTGRES_RLS_SESSION_KEYS = Object.freeze({
  actorUserId: "app.actor_user_id",
  organizationId: "app.organization_id",
  actorScope: "app.actor_scope",
  requestId: "app.request_id",
} as const);

const authenticatedTenantScopeSchema = z.enum([
  "PATIENT",
  "DOCTOR",
  "ORGANIZATION_MEMBER",
  "PLATFORM_ADMIN",
  "SYSTEM",
]);

const tenantTransactionContextSchema = z.object({
  actorUserId: z.string().uuid("actorUserId must be a valid UUID"),
  organizationId: z.string().uuid("organizationId must be a valid UUID"),
  actorScope: authenticatedTenantScopeSchema,
  requestId: z.string().trim().min(1).max(128),
});

const platformSystemContextSchema = z.object({
  actorUserId: z.string().uuid("actorUserId must be a valid UUID"),
  actorScope: z.enum(["PLATFORM_ADMIN", "SYSTEM"]),
  requestId: z.string().trim().min(1).max(128),
});

/**
 * Server-derived authenticated actor & tenant execution context for PostgreSQL RLS.
 *
 * SECURITY BOUNDARY NOTICE:
 * Tenant RLS policies established in STEP 03 enforce organization-level row
 * isolation and fail-closed missing-context denial. They are NOT complete
 * production clinical authorization. Future patient clinical access MUST
 * additionally enforce application-level identity verification, active care
 * relationships, legal guardian authority, and explicit patient consent policies.
 */
export interface TenantExecutionContext {
  readonly actorUserId: UserId | string;
  readonly organizationId: OrganizationId | string;
  readonly actorScope: Exclude<ActorScope, "ANONYMOUS">;
  readonly requestId: string;
}

export interface PlatformSystemExecutionContext {
  readonly actorUserId: UserId | string;
  readonly actorScope: "PLATFORM_ADMIN" | "SYSTEM";
  readonly requestId: string;
}

export interface TenantTransactionOptions {
  readonly maxWaitMs?: number;
  readonly timeoutMs?: number;
  readonly isolationLevel?: Prisma.TransactionIsolationLevel;
}

export type TenantTransactionClient = Prisma.TransactionClient;

/**
 * Validates server-derived tenant actor context before opening any DB transaction.
 * Fails closed with `AuthorizationError` when actor, tenant, scope, or requestId is invalid.
 */
export function validateTenantExecutionContext(
  context: unknown,
): Readonly<z.infer<typeof tenantTransactionContextSchema>> {
  const parsed = tenantTransactionContextSchema.safeParse(context);
  if (!parsed.success) {
    throw new AuthorizationError(
      "Missing or invalid authenticated tenant context.",
    );
  }
  return Object.freeze(parsed.data);
}

/**
 * Executes a Prisma interactive transaction with strictly parameterized,
 * transaction-local (`is_local = true`) PostgreSQL session GUCs via `set_config()`.
 *
 * Isolation Guarantees:
 * - Zero string interpolation (uses Prisma bound SQL parameters `$1..$4`).
 * - Transaction-scoped (`set_config(..., true)`): automatically cleared by PostgreSQL
 *   on COMMIT or ROLLBACK, preventing any tenant context leakage across pooled connections.
 * - Rejects missing/invalid/ANONYMOUS actor or tenant context before hitting PostgreSQL.
 * - Enforced at the database layer via FORCE ROW LEVEL SECURITY and `NOBYPASSRLS` runtime roles.
 */
export async function withTenantTransaction<T>(
  prisma: PrismaClient,
  context: TenantExecutionContext,
  callback: (tx: TenantTransactionClient) => Promise<T>,
  options: TenantTransactionOptions = {},
): Promise<T> {
  const validated = validateTenantExecutionContext(context);

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`
        SELECT
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorUserId}, ${validated.actorUserId}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.organizationId}, ${validated.organizationId}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorScope}, ${validated.actorScope}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.requestId}, ${validated.requestId}, true)
      `;

      return callback(tx);
    },
    {
      maxWait: options.maxWaitMs ?? 5_000,
      timeout: options.timeoutMs ?? 10_000,
      ...(options.isolationLevel !== undefined
        ? { isolationLevel: options.isolationLevel }
        : {}),
    },
  );
}

/**
 * Executes a non-tenant platform/system audit transaction with explicitly cleared
 * organization context (`app.organization_id = ""`), ensuring zero accidental
 * tenant-scoped access or pool context carryover.
 */
export async function withPlatformSystemTransaction<T>(
  prisma: PrismaClient,
  context: PlatformSystemExecutionContext,
  callback: (tx: TenantTransactionClient) => Promise<T>,
  options: TenantTransactionOptions = {},
): Promise<T> {
  const parsed = platformSystemContextSchema.safeParse(context);
  if (!parsed.success) {
    throw new AuthorizationError(
      "Missing or invalid platform system execution context.",
    );
  }

  const validated = parsed.data;

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`
        SELECT
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorUserId}, ${validated.actorUserId}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.organizationId}, '', true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorScope}, ${validated.actorScope}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.requestId}, ${validated.requestId}, true)
      `;

      return callback(tx);
    },
    {
      maxWait: options.maxWaitMs ?? 5_000,
      timeout: options.timeoutMs ?? 10_000,
      ...(options.isolationLevel !== undefined
        ? { isolationLevel: options.isolationLevel }
        : {}),
    },
  );
}

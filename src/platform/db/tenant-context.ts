import "server-only";
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { AuthorizationError } from "@/platform/errors";
import type { ActorScope, OrganizationId, UserId } from "@/types/common";

export const POSTGRES_RLS_SESSION_KEYS = Object.freeze({
  actorUserId: "app.actor_user_id",
  organizationId: "app.organization_id",
  actorScope: "app.actor_scope",
  actorEmail: "app.actor_email",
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

const selfMembershipLookupContextSchema = z.object({
  actorUserId: z.string().uuid("actorUserId must be a valid UUID"),
  requestId: z.string().trim().min(1).max(128),
});

const selfInvitationLookupContextSchema = z.object({
  actorUserId: z.string().uuid("actorUserId must be a valid UUID"),
  actorEmail: z.string().trim().email("actorEmail must be a valid email"),
  requestId: z.string().trim().min(1).max(128),
});

/**
 * Server-derived authenticated actor & tenant execution context for PostgreSQL RLS.
 *
 * SECURITY & TRUST BOUNDARY NOTICE (STEP 03 + STEP 05):
 * 1. PostgreSQL session GUCs (`app.actor_user_id`, `app.organization_id`,
 *    `app.actor_scope`, `app.actor_email`, `app.request_id`) are NOT independently
 *    authenticated identity claims. They MUST ONLY be populated by trusted server-side
 *    authorization services AFTER live PostgreSQL session verification and membership checks.
 * 2. Every helper sets `is_local = true` (`set_config(..., true)`) so GUCs automatically
 *    clear on transaction COMMIT or ROLLBACK, preventing cross-request leakage over pooled
 *    connections.
 * 3. Runtime database roles (`medisphere_dev_app`, `medisphere_test_app`) enforce
 *    `NOBYPASSRLS`, and organization-scoped tables enforce `ENABLE` + `FORCE ROW LEVEL SECURITY`.
 * 4. Organization RLS establishes multi-tenant isolation, NOT complete clinical patient
 *    record access control (deferred to STEP 07 & STEP 10 care/consent workflows).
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

export interface SelfMembershipLookupContext {
  readonly actorUserId: UserId | string;
  readonly requestId: string;
}

export interface SelfInvitationLookupContext {
  readonly actorUserId: UserId | string;
  readonly actorEmail: string;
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
          set_config(${POSTGRES_RLS_SESSION_KEYS.requestId}, ${validated.requestId}, true),
          set_config('app.actor_email', '', true)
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
 * Executes a non-tenant platform/system compliance or audit transaction with
 * explicitly cleared organization context (`app.organization_id = ""`).
 * Must ONLY be invoked after explicit platform permission + MFA verification
 * or by internal server-only auth/audit subsystems.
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
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorEmail}, '', true),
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
 * Narrowly scoped membership-resolution transaction (`app.actor_scope = 'SELF_MEMBERSHIP_LOOKUP'`).
 * Allows an authenticated user to read ONLY their own `organization_members` rows
 * and metadata of organizations/branches they belong to, WITHOUT `BYPASSRLS` or
 * trusting any unverified client-supplied tenant ID.
 */
export async function withSelfMembershipLookupTransaction<T>(
  prisma: PrismaClient,
  context: SelfMembershipLookupContext,
  callback: (tx: TenantTransactionClient) => Promise<T>,
  options: TenantTransactionOptions = {},
): Promise<T> {
  const parsed = selfMembershipLookupContextSchema.safeParse(context);
  if (!parsed.success) {
    throw new AuthorizationError(
      "Missing or invalid authenticated membership lookup context.",
    );
  }

  const validated = parsed.data;

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`
        SELECT
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorUserId}, ${validated.actorUserId}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.organizationId}, '', true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorScope}, 'SELF_MEMBERSHIP_LOOKUP', true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorEmail}, '', true),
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
 * Narrowly scoped self-invitation resolution transaction (`app.actor_scope = 'SELF_INVITATION_LOOKUP'`).
 * Allows an email-verified authenticated user to read, accept, or reject ONLY invitations
 * addressed to their own verified email (`lower(email) = lower(app.actor_email)`),
 * without `BYPASSRLS` or cross-tenant exposure.
 */
export async function withSelfInvitationLookupTransaction<T>(
  prisma: PrismaClient,
  context: SelfInvitationLookupContext,
  callback: (tx: TenantTransactionClient) => Promise<T>,
  options: TenantTransactionOptions = {},
): Promise<T> {
  const parsed = selfInvitationLookupContextSchema.safeParse(context);
  if (!parsed.success) {
    throw new AuthorizationError(
      "Missing or invalid authenticated invitation lookup context.",
    );
  }

  const validated = parsed.data;

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`
        SELECT
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorUserId}, ${validated.actorUserId}, true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.organizationId}, '', true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorScope}, 'SELF_INVITATION_LOOKUP', true),
          set_config(${POSTGRES_RLS_SESSION_KEYS.actorEmail}, ${validated.actorEmail.toLowerCase()}, true),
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

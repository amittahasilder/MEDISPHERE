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

const userAccountContextSchema = z.object({
  actorUserId: z.string().uuid("actorUserId must be a valid UUID"),
  actorScope: z.enum(["PATIENT", "DOCTOR"]),
  requestId: z.string().trim().min(1).max(128),
});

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

export interface UserAccountExecutionContext {
  readonly actorUserId: UserId | string;
  readonly actorScope: "PATIENT" | "DOCTOR";
  readonly requestId: string;
}

export interface TenantTransactionOptions {
  readonly maxWaitMs?: number;
  readonly timeoutMs?: number;
  readonly isolationLevel?: Prisma.TransactionIsolationLevel;
}

export type TenantTransactionClient = Prisma.TransactionClient;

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

export async function withUserAccountTransaction<T>(
  prisma: PrismaClient,
  context: UserAccountExecutionContext,
  callback: (tx: TenantTransactionClient) => Promise<T>,
  options: TenantTransactionOptions = {},
): Promise<T> {
  const parsed = userAccountContextSchema.safeParse(context);
  if (!parsed.success) {
    throw new AuthorizationError(
      "Missing or invalid authenticated user execution context.",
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

import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  POSTGRES_RLS_SESSION_KEYS,
  validateTenantExecutionContext,
  withPlatformSystemTransaction,
  withTenantTransaction,
} from "@/platform/db/tenant-context";
import { AuthorizationError } from "@/platform/errors";

const VALID_ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const VALID_ORG_ID = "22222222-2222-4222-8222-222222222222";

describe("Tenant execution context validation & parameterized RLS setup", () => {
  it("accepts a valid server-derived authenticated tenant context", () => {
    const validated = validateTenantExecutionContext({
      actorUserId: VALID_ACTOR_ID,
      organizationId: VALID_ORG_ID,
      actorScope: "ORGANIZATION_MEMBER",
      requestId: "req-123",
    });

    expect(validated.actorUserId).toBe(VALID_ACTOR_ID);
    expect(validated.organizationId).toBe(VALID_ORG_ID);
    expect(validated.actorScope).toBe("ORGANIZATION_MEMBER");
  });

  it("fails closed with AuthorizationError on missing, non-UUID, or ANONYMOUS context", () => {
    expect(() =>
      validateTenantExecutionContext({
        actorUserId: "",
        organizationId: VALID_ORG_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: "req-1",
      }),
    ).toThrow(AuthorizationError);

    expect(() =>
      validateTenantExecutionContext({
        actorUserId: VALID_ACTOR_ID,
        organizationId: "not-a-uuid'; DROP TABLE users;--",
        actorScope: "ORGANIZATION_MEMBER",
        requestId: "req-2",
      }),
    ).toThrow(AuthorizationError);

    expect(() =>
      validateTenantExecutionContext({
        actorUserId: VALID_ACTOR_ID,
        organizationId: VALID_ORG_ID,
        actorScope: "ANONYMOUS",
        requestId: "req-3",
      }),
    ).toThrow(AuthorizationError);

    expect(() =>
      validateTenantExecutionContext({
        actorUserId: VALID_ACTOR_ID,
        organizationId: VALID_ORG_ID,
        actorScope: "DOCTOR",
        requestId: "   ",
      }),
    ).toThrow(AuthorizationError);
  });

  it("uses strictly parameterized transaction-local set_config calls inside withTenantTransaction", async () => {
    const executeRaw = vi.fn().mockResolvedValue(1);
    const fakeTx = { $executeRaw: executeRaw };
    const transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn(fakeTx),
    );
    const fakePrisma = { $transaction: transaction } as unknown as PrismaClient;

    const result = await withTenantTransaction(
      fakePrisma,
      {
        actorUserId: VALID_ACTOR_ID,
        organizationId: VALID_ORG_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: "req-rls-001",
      },
      async () => "ok",
    );

    expect(result).toBe("ok");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(executeRaw).toHaveBeenCalledTimes(1);

    // Verify Prisma tagged template literal arguments (SQL chunks + bound values)
    const callArgs = executeRaw.mock.calls[0] as unknown[];
    const sqlStrings = callArgs[0] as readonly string[];
    const sqlJoined = sqlStrings.join("?");
    expect(sqlJoined).toContain("set_config");
    expect(sqlJoined).toContain(", true)");
    // Raw UUID values must be passed as bound parameters, NEVER interpolated into SQL text
    expect(sqlJoined).not.toContain(VALID_ACTOR_ID);
    expect(sqlJoined).not.toContain(VALID_ORG_ID);
    expect(callArgs.slice(1)).toEqual([
      POSTGRES_RLS_SESSION_KEYS.actorUserId,
      VALID_ACTOR_ID,
      POSTGRES_RLS_SESSION_KEYS.organizationId,
      VALID_ORG_ID,
      POSTGRES_RLS_SESSION_KEYS.actorScope,
      "ORGANIZATION_MEMBER",
      POSTGRES_RLS_SESSION_KEYS.requestId,
      "req-rls-001",
    ]);
  });

  it("explicitly clears organization context in withPlatformSystemTransaction", async () => {
    const executeRaw = vi.fn().mockResolvedValue(1);
    const fakeTx = { $executeRaw: executeRaw };
    const transaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn(fakeTx),
    );
    const fakePrisma = { $transaction: transaction } as unknown as PrismaClient;

    await withPlatformSystemTransaction(
      fakePrisma,
      {
        actorUserId: VALID_ACTOR_ID,
        actorScope: "SYSTEM",
        requestId: "req-sys-001",
      },
      async () => true,
    );

    const callArgs = executeRaw.mock.calls[0] as unknown[];
    const sqlJoined = (callArgs[0] as readonly string[]).join("?");
    expect(sqlJoined).toContain("set_config(?, '', true)");
  });
});

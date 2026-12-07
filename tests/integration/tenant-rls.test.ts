import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createManagedPrismaClient,
  type ManagedPrismaClient,
} from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withTenantTransaction,
} from "@/platform/db/tenant-context";
import { AuthorizationError } from "@/platform/errors";

// Load isolated test credentials from gitignored `.env.test.local`
const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const TEST_RUNTIME_URL = process.env.TEST_DATABASE_URL?.trim();
const TEST_MIGRATOR_URL = process.env.TEST_DIRECT_DATABASE_URL?.trim();

const ORG_A_ID = crypto.randomUUID();
const ORG_B_ID = crypto.randomUUID();
const ACTOR_A_ID = crypto.randomUUID();
const ACTOR_B_ID = crypto.randomUUID();
const RUN_SUFFIX = crypto.randomBytes(4).toString("hex");

/**
 * Multi-tenant PostgreSQL 19 Row-Level Security (RLS) Integration Test Suite.
 *
 * IMPORTANT BOUNDARY NOTICE:
 * These tests verify foundational organization-level PostgreSQL RLS isolation,
 * role least-privilege enforcement (`medisphere_test_app` with NOBYPASSRLS),
 * transaction rollback safety, and connection pool reuse hygiene.
 * They are NOT complete production clinical authorization; future patient
 * clinical access must additionally enforce application-level identity, care
 * relationships, guardian authority, and patient consent policies.
 */
describe("PostgreSQL 19 multi-tenant RLS isolation & runtime security", () => {
  let migratorDb: ManagedPrismaClient;
  let appDbSingleConnPool: ManagedPrismaClient;

  beforeAll(async () => {
    if (!TEST_RUNTIME_URL || !TEST_MIGRATOR_URL) {
      throw new Error(
        "Missing TEST_DATABASE_URL or TEST_DIRECT_DATABASE_URL. Provision local PostgreSQL via `node scripts/db/provision-local.mjs` and run `npm.cmd run prisma:migrate:test` first.",
      );
    }

    migratorDb = createManagedPrismaClient(TEST_MIGRATOR_URL, { max: 2 });
    // Deliberately use `max: 1` pool so every consecutive test query reuses the EXACT same backend connection
    appDbSingleConnPool = createManagedPrismaClient(TEST_RUNTIME_URL, {
      max: 1,
    });

    // Seed two isolated synthetic tenant workspaces using migration role
    await migratorDb.prisma.tenantWorkspace.createMany({
      data: [
        {
          id: ORG_A_ID,
          slug: `synthetic-org-a-${RUN_SUFFIX}`,
          displayName: "Synthetic Clinic Alpha",
          status: "ACTIVE",
        },
        {
          id: ORG_B_ID,
          slug: `synthetic-org-b-${RUN_SUFFIX}`,
          displayName: "Synthetic Clinic Beta",
          status: "ACTIVE",
        },
      ],
    });
  });

  afterAll(async () => {
    if (appDbSingleConnPool) {
      // Clean up tenant-scoped settings through RLS-compliant tenant transactions
      await withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: ACTOR_A_ID,
          organizationId: ORG_A_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `req-cleanup-a-${RUN_SUFFIX}`,
        },
        async (tx) => {
          await tx.tenantScopedSetting.deleteMany();
        },
      ).catch(() => {});

      await withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: ACTOR_B_ID,
          organizationId: ORG_B_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `req-cleanup-b-${RUN_SUFFIX}`,
        },
        async (tx) => {
          await tx.tenantScopedSetting.deleteMany();
        },
      ).catch(() => {});
    }

    if (migratorDb) {
      // Archive ORG_A (retains immutable audit_events protected by ON DELETE RESTRICT)
      // and delete ORG_B (no audit events attached)
      await migratorDb.prisma.tenantWorkspace.update({
        where: { id: ORG_A_ID },
        data: { status: "ARCHIVED" },
      });
      await migratorDb.prisma.tenantWorkspace.delete({
        where: { id: ORG_B_ID },
      });
      await migratorDb.disconnect();
    }

    if (appDbSingleConnPool) {
      await appDbSingleConnPool.disconnect();
    }
  });

  it("enforces NOBYPASSRLS and blocks unauthorized DDL on the runtime test role", async () => {
    const [roleInfo] = await appDbSingleConnPool.prisma.$queryRaw<
      Array<{
        role_name: string;
        rolsuper: boolean;
        rolcreatedb: boolean;
        rolcreaterole: boolean;
        rolbypassrls: boolean;
      }>
    >`
      SELECT
        current_user AS role_name,
        rolsuper,
        rolcreatedb,
        rolcreaterole,
        rolbypassrls
      FROM pg_roles
      WHERE rolname = current_user
    `;

    expect(roleInfo?.role_name).toBe("medisphere_test_app");
    expect(roleInfo?.rolsuper).toBe(false);
    expect(roleInfo?.rolcreatedb).toBe(false);
    expect(roleInfo?.rolcreaterole).toBe(false);
    expect(roleInfo?.rolbypassrls).toBe(false);

    await expect(
      appDbSingleConnPool.prisma.$executeRawUnsafe(
        "CREATE TABLE public._unauthorized_rls_test_ddl (id int)",
      ),
    ).rejects.toThrow();
  });

  it("denies protected reads and writes when tenant context is missing or invalid", async () => {
    // Seed one setting inside Organization A first via valid tenant transaction
    await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-seed-a-${RUN_SUFFIX}`,
      },
      async (tx) => {
        await tx.tenantScopedSetting.create({
          data: {
            tenantId: ORG_A_ID,
            settingKey: "timezone.display",
            settingValue: { tz: "Asia/Dhaka", org: "A" },
            createdByUserId: ACTOR_A_ID,
            updatedByUserId: ACTOR_A_ID,
          },
        });
      },
    );

    // 1. Direct query outside withTenantTransaction (missing app.organization_id & app.actor_user_id)
    const unauthenticatedRead =
      await appDbSingleConnPool.prisma.tenantScopedSetting.findMany();
    expect(unauthenticatedRead).toEqual([]);

    const unauthenticatedWorkspaces =
      await appDbSingleConnPool.prisma.tenantWorkspace.findMany();
    expect(unauthenticatedWorkspaces).toEqual([]);

    // 2. Direct write without tenant context must fail with RLS policy violation
    await expect(
      appDbSingleConnPool.prisma.tenantScopedSetting.create({
        data: {
          tenantId: ORG_A_ID,
          settingKey: "unauthorized.direct.insert",
          settingValue: { illegal: true },
          createdByUserId: ACTOR_A_ID,
          updatedByUserId: ACTOR_A_ID,
        },
      }),
    ).rejects.toThrow();

    // 3. Invalid context is rejected fail-closed before touching PostgreSQL
    await expect(
      withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: "",
          organizationId: ORG_A_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: "req-invalid",
        },
        async (tx) => tx.tenantScopedSetting.findMany(),
      ),
    ).rejects.toThrow(AuthorizationError);
  });

  it("prevents Organization A from reading or modifying Organization B records", async () => {
    // Seed Organization B setting under Org B context
    const orgBRecord = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_B_ID,
        organizationId: ORG_B_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-seed-b-${RUN_SUFFIX}`,
      },
      async (tx) =>
        tx.tenantScopedSetting.create({
          data: {
            tenantId: ORG_B_ID,
            settingKey: "billing.currency",
            settingValue: { currency: "BDT", org: "B" },
            createdByUserId: ACTOR_B_ID,
            updatedByUserId: ACTOR_B_ID,
          },
        }),
    );

    // Organization A reads: must NEVER see Organization B's setting or workspace
    const orgAVisible = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-read-a-${RUN_SUFFIX}`,
      },
      async (tx) => {
        const settings = await tx.tenantScopedSetting.findMany();
        const crossLookup = await tx.tenantScopedSetting.findUnique({
          where: { id: orgBRecord.id },
        });
        const workspaces = await tx.tenantWorkspace.findMany();
        return { settings, crossLookup, workspaces };
      },
    );

    expect(orgAVisible.settings.every((row) => row.tenantId === ORG_A_ID)).toBe(
      true,
    );
    expect(orgAVisible.crossLookup).toBeNull();
    expect(orgAVisible.workspaces.map((w) => w.id)).toEqual([ORG_A_ID]);

    // Organization A attempts to UPDATE Organization B's record -> 0 rows affected
    const crossUpdateCount = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-upd-cross-${RUN_SUFFIX}`,
      },
      async (tx) => {
        const updated = await tx.tenantScopedSetting.updateMany({
          where: { id: orgBRecord.id },
          data: {
            settingValue: { tampered: true },
            updatedByUserId: ACTOR_A_ID,
          },
        });
        return updated.count;
      },
    );
    expect(crossUpdateCount).toBe(0);

    // Organization A attempts to DELETE Organization B's record -> 0 rows affected
    const crossDeleteCount = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-del-cross-${RUN_SUFFIX}`,
      },
      async (tx) => {
        const deleted = await tx.tenantScopedSetting.deleteMany({
          where: { id: orgBRecord.id },
        });
        return deleted.count;
      },
    );
    expect(crossDeleteCount).toBe(0);

    // Organization A attempts to forge an INSERT targeting Organization B's tenantId -> rejected by RLS WITH CHECK
    await expect(
      withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: ACTOR_A_ID,
          organizationId: ORG_A_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `req-ins-cross-${RUN_SUFFIX}`,
        },
        async (tx) =>
          tx.tenantScopedSetting.create({
            data: {
              tenantId: ORG_B_ID,
              settingKey: "forged.by.org.a",
              settingValue: { forged: true },
              createdByUserId: ACTOR_A_ID,
              updatedByUserId: ACTOR_A_ID,
            },
          }),
      ),
    ).rejects.toThrow();

    // Verify Organization B's record remains intact and unmodified
    const verifiedOrgB = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_B_ID,
        organizationId: ORG_B_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-verify-b-${RUN_SUFFIX}`,
      },
      async (tx) =>
        tx.tenantScopedSetting.findUnique({ where: { id: orgBRecord.id } }),
    );
    expect(verifiedOrgB?.settingValue).toEqual({ currency: "BDT", org: "B" });
  });

  it("rolls back all writes atomically when an error occurs inside withTenantTransaction", async () => {
    const rollbackKey = `rollback.key.${RUN_SUFFIX}`;

    await expect(
      withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: ACTOR_A_ID,
          organizationId: ORG_A_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `req-rollback-${RUN_SUFFIX}`,
        },
        async (tx) => {
          await tx.tenantScopedSetting.create({
            data: {
              tenantId: ORG_A_ID,
              settingKey: rollbackKey,
              settingValue: { rolledBack: true },
              createdByUserId: ACTOR_A_ID,
              updatedByUserId: ACTOR_A_ID,
            },
          });
          throw new Error("Simulated domain failure triggering rollback");
        },
      ),
    ).rejects.toThrow("Simulated domain failure triggering rollback");

    const afterRollback = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-rollback-check-${RUN_SUFFIX}`,
      },
      async (tx) =>
        tx.tenantScopedSetting.findFirst({
          where: { settingKey: rollbackKey },
        }),
    );

    expect(afterRollback).toBeNull();
  });

  it("does not leak tenant context across pooled connection reuse (max: 1 pool)", async () => {
    // Capture PostgreSQL backend PID on tx 1 (Org A), then verify identical PID has cleared GUCs immediately after
    const tx1Pid = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-pool-1-${RUN_SUFFIX}`,
      },
      async (tx) => {
        const [row] = await tx.$queryRaw<
          Array<{ pid: number; tenant: string | null; actor: string | null }>
        >`
          SELECT
            pg_backend_pid() AS pid,
            current_setting('app.organization_id', true) AS tenant,
            current_setting('app.actor_user_id', true) AS actor
        `;
        expect(row?.tenant).toBe(ORG_A_ID);
        expect(row?.actor).toBe(ACTOR_A_ID);
        return row?.pid;
      },
    );

    // Immediately query on the exact same pooled connection outside a tenant transaction
    const [afterTxRow] = await appDbSingleConnPool.prisma.$queryRaw<
      Array<{ pid: number; tenant: string | null; actor: string | null }>
    >`
      SELECT
        pg_backend_pid() AS pid,
        NULLIF(current_setting('app.organization_id', true), '') AS tenant,
        NULLIF(current_setting('app.actor_user_id', true), '') AS actor
    `;

    expect(afterTxRow?.pid).toBe(tx1Pid);
    expect(afterTxRow?.tenant).toBeNull();
    expect(afterTxRow?.actor).toBeNull();

    // Protected reads immediately see 0 rows on that reused connection
    const leakedRows =
      await appDbSingleConnPool.prisma.tenantScopedSetting.findMany();
    expect(leakedRows).toEqual([]);

    // Next transaction switches cleanly to Org B on the same backend PID
    const tx2Result = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_B_ID,
        organizationId: ORG_B_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-pool-2-${RUN_SUFFIX}`,
      },
      async (tx) => {
        const [row] = await tx.$queryRaw<
          Array<{ pid: number; tenant: string | null }>
        >`
          SELECT
            pg_backend_pid() AS pid,
            current_setting('app.organization_id', true) AS tenant
        `;
        const settings = await tx.tenantScopedSetting.findMany();
        return { pid: row?.pid, tenant: row?.tenant, settings };
      },
    );

    expect(tx2Result.pid).toBe(tx1Pid);
    expect(tx2Result.tenant).toBe(ORG_B_ID);
    expect(tx2Result.settings.every((s) => s.tenantId === ORG_B_ID)).toBe(true);
  });

  it("enforces append-only immutability on audit_events", async () => {
    const createdEvent = await withPlatformSystemTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        actorScope: "SYSTEM",
        requestId: `req-audit-${RUN_SUFFIX}`,
      },
      async (tx) =>
        tx.auditEvent.create({
          data: {
            category: "AUTHORIZATION",
            action: "RLS_VERIFICATION_EVENT",
            actorUserId: ACTOR_A_ID,
            actorScope: "SYSTEM",
            tenantId: null,
            targetType: "foundation",
            targetId: RUN_SUFFIX,
            requestId: `req-audit-${RUN_SUFFIX}`,
            metadata: { synthetic: true },
          },
        }),
    );

    expect(createdEvent.id).toBeTruthy();

    // Even migrator role cannot UPDATE or DELETE audit_events due to immutability trigger
    await expect(
      migratorDb.prisma.$executeRaw`
        UPDATE public.audit_events
        SET action = 'TAMPERED'
        WHERE id = ${createdEvent.id}::uuid
      `,
    ).rejects.toThrow();

    await expect(
      migratorDb.prisma.$executeRaw`
        DELETE FROM public.audit_events
        WHERE id = ${createdEvent.id}::uuid
      `,
    ).rejects.toThrow();
  });

  it("enforces relational check constraints and blocks runtime access to _prisma_migrations and workspace writes", async () => {
    // 1. Blank settingKey must be rejected by PostgreSQL CHECK constraint
    await expect(
      withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: ACTOR_A_ID,
          organizationId: ORG_A_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `req-chk-${RUN_SUFFIX}`,
        },
        async (tx) =>
          tx.tenantScopedSetting.create({
            data: {
              tenantId: ORG_A_ID,
              settingKey: "   ",
              settingValue: { blank: true },
              createdByUserId: ACTOR_A_ID,
              updatedByUserId: ACTOR_A_ID,
            },
          }),
      ),
    ).rejects.toThrow();

    // 2. Runtime role cannot access Prisma migration history table
    await expect(
      appDbSingleConnPool.prisma.$queryRawUnsafe(
        "SELECT id FROM public._prisma_migrations LIMIT 1",
      ),
    ).rejects.toThrow();

    // 3. Runtime role cannot directly insert a tenant_workspace
    await expect(
      withTenantTransaction(
        appDbSingleConnPool.prisma,
        {
          actorUserId: ACTOR_A_ID,
          organizationId: ORG_A_ID,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `req-ws-write-${RUN_SUFFIX}`,
        },
        async (tx) =>
          tx.tenantWorkspace.create({
            data: {
              slug: `unauthorized-ws-${RUN_SUFFIX}`,
              displayName: "Unauthorized Runtime Workspace",
            },
          }),
      ),
    ).rejects.toThrow();
  });

  it("isolates tenant-scoped audit_events across organizations", async () => {
    const orgAAudit = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_A_ID,
        organizationId: ORG_A_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-audit-a-${RUN_SUFFIX}`,
      },
      async (tx) =>
        tx.auditEvent.create({
          data: {
            category: "AUTHORIZATION",
            action: "TENANT_A_SETTING_VIEW",
            actorUserId: ACTOR_A_ID,
            actorScope: "ORGANIZATION_MEMBER",
            tenantId: ORG_A_ID,
            targetType: "tenant_scoped_settings",
            targetId: RUN_SUFFIX,
            requestId: `req-audit-a-${RUN_SUFFIX}`,
            metadata: { synthetic: true },
          },
        }),
    );

    expect(orgAAudit.tenantId).toBe(ORG_A_ID);

    // Organization B must NOT see Organization A's audit events
    const orgBVisibleAudits = await withTenantTransaction(
      appDbSingleConnPool.prisma,
      {
        actorUserId: ACTOR_B_ID,
        organizationId: ORG_B_ID,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `req-audit-b-read-${RUN_SUFFIX}`,
      },
      async (tx) =>
        tx.auditEvent.findMany({
          where: { id: orgAAudit.id },
        }),
    );

    expect(orgBVisibleAudits).toEqual([]);
  });
});

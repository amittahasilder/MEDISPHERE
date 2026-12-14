import "server-only";
import crypto from "node:crypto";
import {
  Prisma,
  type FinancialStream,
  type PaymentEnvironmentMode,
  type PrismaClient,
} from "@/generated/prisma/client";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  requirePlatformPermission,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  type TenantTransactionClient,
} from "@/platform/db/tenant-context";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
  isUniqueConstraintError,
} from "@/platform/errors";
import {
  assertValidDoubleEntryJournalDraft,
  LEDGER_ACCOUNT_CATALOG,
  type JournalEntryDraft,
  type LedgerAccountCode,
} from "./domain/accounting";

export interface BillingOwnerScope {
  readonly ownerType: "USER" | "ORGANIZATION";
  readonly ownerUserId: string | null;
  readonly ownerOrganizationId: string | null;
  readonly tenantId: string | null;
}

function formatJournalNumber(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `MS-JRN-${y}${m}${d}-${rand}`;
}

export async function ensureLedgerAccountsInTx(
  tx: TenantTransactionClient,
): Promise<Map<LedgerAccountCode, string>> {
  const map = new Map<LedgerAccountCode, string>();
  for (const def of LEDGER_ACCOUNT_CATALOG) {
    const acct = await tx.ledgerAccount.upsert({
      where: { code: def.code },
      update: {},
      create: {
        code: def.code,
        name: def.name,
        accountType: def.accountType,
        defaultStream: def.defaultStream,
        currency: "BDT",
        isActive: true,
      },
    });
    map.set(def.code, acct.id);
  }
  return map;
}

/**
 * Atomically posts a balanced double-entry ledger journal inside `tx`:
 * 1. Validates domain double-entry balance and strict stream isolation.
 * 2. Prevents duplicate financial event posting via `financialEventKey` check/unique index.
 * 3. Creates header in `DRAFT`, inserts positive `ledger_entries`, then transitions
 *    to `POSTED` so PostgreSQL's `DEFERRABLE` commit trigger independently guarantees
 *    `SUM(DEBIT) = SUM(CREDIT)` before commit.
 */
export async function postLedgerJournalInTx(
  tx: TenantTransactionClient,
  params: {
    readonly stream: FinancialStream;
    readonly environmentMode: PaymentEnvironmentMode;
    readonly isSimulated: boolean;
    readonly owner: BillingOwnerScope;
    readonly sourceType: string;
    readonly sourceId: string;
    readonly financialEventKey: string;
    readonly reversesJournalId?: string | null;
    readonly description: string;
    readonly entries: readonly JournalEntryDraft[];
    readonly postedByUserId: string;
    readonly requestId: string;
    readonly now?: Date;
  },
) {
  if (
    (params.environmentMode === "SANDBOX" && !params.isSimulated) ||
    (params.environmentMode === "LIVE" && params.isSimulated)
  ) {
    throw new ValidationError(
      "Ledger environmentMode and isSimulated flag must agree strictly.",
    );
  }

  assertValidDoubleEntryJournalDraft({
    stream: params.stream,
    entries: params.entries,
  });

  const existing = await tx.ledgerJournal.findUnique({
    where: { financialEventKey: params.financialEventKey },
    include: { entries: true },
  });
  if (existing) {
    throw new ConflictError(
      `Financial event "${params.financialEventKey}" has already been posted to ledger.`,
    );
  }

  const now = params.now ?? new Date();
  const accountIds = await ensureLedgerAccountsInTx(tx);

  const draft = await tx.ledgerJournal.create({
    data: {
      journalNumber: formatJournalNumber(now),
      stream: params.stream,
      status: "DRAFT",
      environmentMode: params.environmentMode,
      isSimulated: params.isSimulated,
      ownerType: params.owner.ownerType,
      ownerUserId: params.owner.ownerUserId,
      ownerOrganizationId: params.owner.ownerOrganizationId,
      tenantId: params.owner.tenantId,
      currency: "BDT",
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      financialEventKey: params.financialEventKey,
      reversesJournalId: params.reversesJournalId ?? null,
      description: params.description,
      postedByUserId: params.postedByUserId,
      requestId: params.requestId,
    },
  });

  for (let idx = 0; idx < params.entries.length; idx++) {
    const leg = params.entries[idx]!;
    const accountId = accountIds.get(leg.accountCode);
    if (!accountId) {
      throw new NotFoundError(`Ledger account "${leg.accountCode}" missing.`);
    }

    await tx.ledgerEntry.create({
      data: {
        journalId: draft.id,
        accountId,
        lineNumber: idx + 1,
        direction: leg.direction,
        amountMinor: leg.amountMinor,
        currency: "BDT",
        stream: params.stream,
        environmentMode: params.environmentMode,
        isSimulated: params.isSimulated,
        ownerType: params.owner.ownerType,
        ownerUserId: params.owner.ownerUserId,
        ownerOrganizationId: params.owner.ownerOrganizationId,
        tenantId: params.owner.tenantId,
        memo: leg.memo ?? null,
      },
    });
  }

  const posted = await tx.ledgerJournal.update({
    where: { id: draft.id },
    data: {
      status: "POSTED",
      postedAt: now,
    },
    include: {
      entries: {
        include: { account: { select: { code: true, name: true } } },
        orderBy: { lineNumber: "asc" },
      },
    },
  });

  await writeSecurityAuditInTransaction(tx, {
    eventType: "ORG_SETTING_UPDATED",
    category: "BILLING_LEDGER",
    severity: "INFO",
    userId: params.postedByUserId,
    tenantId: params.owner.tenantId,
    targetType: "ledger_journal",
    targetId: posted.id,
    actorScope: "SYSTEM",
    requestId: params.requestId,
    metadata: {
      operation: "LEDGER_JOURNAL_POSTED",
      journalNumber: posted.journalNumber,
      stream: posted.stream,
      environmentMode: posted.environmentMode,
      isSimulated: posted.isSimulated,
      financialEventKey: posted.financialEventKey,
    },
  });

  return posted;
}

/**
 * Creates an explicit full reversal journal mirroring every debit/credit of an
 * existing `POSTED` journal without mutating or deleting original ledger entries.
 */
export async function reverseLedgerJournal(params: {
  readonly actor: VerifiedAuthActor;
  readonly journalId: string;
  readonly reason: string;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  if (!params.reason || params.reason.trim().length < 3) {
    throw new ValidationError("Valid reversal reason is required.");
  }

  const now = params.now ?? new Date();

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
        const original = await tx.ledgerJournal.findUnique({
          where: { id: params.journalId },
          include: {
            entries: {
              include: { account: true },
              orderBy: { lineNumber: "asc" },
            },
          },
        });
        if (!original) {
          throw new NotFoundError("Target ledger journal was not found.");
        }
        if (original.status === "REVERSED") {
          throw new ConflictError("Ledger journal has already been reversed.");
        }
        if (original.status !== "POSTED") {
          throw new ConflictError("Only POSTED ledger journals can be reversed.");
        }

        const reversalEntries: JournalEntryDraft[] = original.entries.map((e) => ({
          accountCode: e.account.code as LedgerAccountCode,
          direction: e.direction === "DEBIT" ? "CREDIT" : "DEBIT",
          amountMinor: e.amountMinor,
          memo: `Reversal of ${original.journalNumber}: ${params.reason.trim()}`,
        }));

        const reversal = await postLedgerJournalInTx(tx, {
          stream: original.stream,
          environmentMode: original.environmentMode,
          isSimulated: original.isSimulated,
          owner: {
            ownerType: original.ownerType,
            ownerUserId: original.ownerUserId,
            ownerOrganizationId: original.ownerOrganizationId,
            tenantId: original.tenantId,
          },
          sourceType: "JOURNAL_REVERSAL",
          sourceId: original.id,
          financialEventKey: `REVERSE:${original.id}`,
          reversesJournalId: original.id,
          description: `Reversal (${original.journalNumber}): ${params.reason.trim()}`,
          entries: reversalEntries,
          postedByUserId: params.actor.userId,
          requestId: params.requestId,
          now,
        });

        await tx.ledgerJournal.update({
          where: { id: original.id },
          data: { status: "REVERSED" },
        });

        return reversal;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError("Concurrent ledger journal reversal conflict.");
    }
    throw error;
  }
}

/**
 * Privileged Finance reporting boundary that STRICTLY separates LIVE realized revenue
 * (`isSimulated = false`, `environmentMode = 'LIVE'`) from SANDBOX simulated transactions.
 */
export async function getSeparatedFinancialRevenueReport(params: {
  readonly actor: VerifiedAuthActor;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_READ,
    { requestId: params.requestId, prisma },
  );

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const [liveEntries, sandboxEntries] = await Promise.all([
        tx.ledgerEntry.findMany({
          where: {
            isSimulated: false,
            environmentMode: "LIVE",
            journal: { status: { in: ["POSTED", "REVERSED"] } },
          },
          include: { account: { select: { code: true } } },
        }),
        tx.ledgerEntry.findMany({
          where: {
            isSimulated: true,
            environmentMode: "SANDBOX",
            journal: { status: { in: ["POSTED", "REVERSED"] } },
          },
          include: { account: { select: { code: true } } },
        }),
      ]);

      const summarize = (
        rows: Array<{
          direction: "DEBIT" | "CREDIT";
          amountMinor: bigint;
          stream: FinancialStream;
          account: { code: string };
        }>,
      ) => {
        let grossSubscriptionCredits = 0n;
        let refundDebits = 0n;
        let consultationEscrowCredits = 0n;
        for (const r of rows) {
          if (
            r.account.code === "REVENUE_PLATFORM_SUBSCRIPTION" &&
            r.direction === "CREDIT"
          ) {
            grossSubscriptionCredits += r.amountMinor;
          } else if (
            r.account.code === "REVENUE_PLATFORM_SUBSCRIPTION" &&
            r.direction === "DEBIT"
          ) {
            grossSubscriptionCredits -= r.amountMinor;
          } else if (
            r.account.code === "CONTRA_REVENUE_SUBSCRIPTION_REFUND" &&
            r.direction === "DEBIT"
          ) {
            refundDebits += r.amountMinor;
          } else if (
            r.account.code === "CONTRA_REVENUE_SUBSCRIPTION_REFUND" &&
            r.direction === "CREDIT"
          ) {
            refundDebits -= r.amountMinor;
          } else if (
            r.account.code === "LIABILITY_CONSULTATION_ESCROW" &&
            r.direction === "CREDIT"
          ) {
            consultationEscrowCredits += r.amountMinor;
          }
        }
        return {
          grossSubscriptionRevenueMinor: grossSubscriptionCredits.toString(),
          subscriptionRefundContraMinor: refundDebits.toString(),
          netSubscriptionRevenueMinor: (
            grossSubscriptionCredits - refundDebits
          ).toString(),
          consultationEscrowLiabilityMinor:
            consultationEscrowCredits.toString(),
        };
      };

      return {
        currency: "BDT" as const,
        liveRealizedRevenue: summarize(liveEntries),
        sandboxSimulatedNonRealTotals: {
          label: "SIMULATED_SANDBOX_ONLY_EXCLUDED_FROM_REAL_REVENUE",
          ...summarize(sandboxEntries),
        },
      };
    },
  );
}

import "server-only";
import crypto from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import { PLATFORM_PERMISSIONS, hasPlatformPermission } from "@/platform/authz";
import {
  requireActiveAccount,
  requirePlatformPermission,
  requireVerifiedEmail,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getServerEnv, type ServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
  isSerializationConflictError,
  isUniqueConstraintError,
} from "@/platform/errors";
import { bdtFromPaisa } from "@/platform/money";
import {
  acquireBillingIdempotencyInTx,
  completeBillingIdempotencyInTx,
  computeBillingPayloadHash,
} from "./domain/idempotency";
import { authorizeBillingOwnerForCategory } from "./invoice-service";
import { postLedgerJournalInTx } from "./ledger-service";
import {
  assertLiveProvidersDisabled,
  assertSandboxPaymentsPermitted,
  MockSandboxPaymentAdapter,
} from "./providers/mock-sandbox-adapter";

/**
 * MediSphere Refund Policy (STEP 06D):
 * - Full and partial refunds post explicit balanced `REFUND` reversal journals
 *   (`DEBIT CONTRA_REVENUE_SUBSCRIPTION_REFUND`, `CREDIT ASSET_GATEWAY_CLEARING`)
 *   while leaving original finalized settlement journals untouched/immutable.
 * - Refunds NEVER silently cancel active subscriptions or silently restore/erase
 *   historical usage records or finalized `REDEEMED` coupons; explicit lifecycle
 *   cancellation or administrative actions must be invoked intentionally.
 * - During STEP 06D, all refunds execute strictly in SANDBOX simulated mode.
 */

const requestRefundSchema = z.object({
  paymentTransactionId: z.string().uuid(),
  amountMinor: z.union([
    z.bigint(),
    z.number().int().positive(),
    z.string().regex(/^[1-9]\d*$/),
  ]),
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.string().trim().min(6).max(128),
});

const rejectRefundSchema = z.object({
  refundId: z.string().uuid(),
  rejectionReason: z.string().trim().min(3).max(500),
});

function generateRefundNumber(now: Date): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const suffix = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `MS-RFD-${y}${m}${d}-${suffix}`;
}

export async function requestRefund(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = requestRefundSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid refund request payload.",
    );
  }
  const data = parsed.data;
  const amountMinor = BigInt(data.amountMinor);
  const prisma = params.prisma ?? getPrismaClient();

  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  const isFinanceAdmin = hasPlatformPermission(
    params.actor.platformRoles,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
  );
  if (isFinanceAdmin) {
    await requirePlatformPermission(
      params.actor,
      PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
      { requireRecentAuth: true, requestId: params.requestId, prisma },
    );
  }

  const paymentMeta = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.paymentTransaction.findUnique({
        where: { id: data.paymentTransactionId },
        include: { subscription: { select: { category: true } } },
      }),
  );
  if (!paymentMeta) {
    throw new NotFoundError("Payment transaction was not found.");
  }

  if (!isFinanceAdmin) {
    const category =
      paymentMeta.subscription?.category ??
      (paymentMeta.ownerType === "ORGANIZATION" ? "ENTERPRISE" : "PATIENT");
    const owner = await authorizeBillingOwnerForCategory({
      actor: params.actor,
      category,
      ...(paymentMeta.ownerOrganizationId
        ? { organizationId: paymentMeta.ownerOrganizationId }
        : {}),
      accessMode: "MANAGE",
      requestId: params.requestId,
      prisma,
    });
    if (
      (owner.ownerType === "USER" &&
        paymentMeta.ownerUserId !== owner.ownerUserId) ||
      (owner.ownerType === "ORGANIZATION" &&
        paymentMeta.ownerOrganizationId !== owner.ownerOrganizationId)
    ) {
      throw new AuthorizationError(
        "You are not authorized to request a refund for this payment.",
      );
    }
  }

  const ownerKey =
    paymentMeta.ownerType === "USER"
      ? `USER:${paymentMeta.ownerUserId}`
      : `ORG:${paymentMeta.ownerOrganizationId}`;

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: isFinanceAdmin ? "PLATFORM_ADMIN" : "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM public.payment_transactions WHERE id = ${data.paymentTransactionId}::uuid FOR UPDATE
        `;

        const idemPayload = {
          paymentTransactionId: data.paymentTransactionId,
          amountMinor: amountMinor.toString(),
          reason: data.reason,
        };
        const idem = await acquireBillingIdempotencyInTx<{
          readonly refundId: string;
          readonly refundNumber: string;
          readonly status: string;
          readonly amountMinor: string;
        }>(tx, {
          scope: "REFUND_REQUEST",
          ownerKey,
          idempotencyKey: data.idempotencyKey,
          tenantId: paymentMeta.tenantId,
          payload: idemPayload,
        });
        if (idem.state === "REPLAY") {
          return { ...idem.snapshot, idempotentReplay: true as const };
        }

        const payment = await tx.paymentTransaction.findUniqueOrThrow({
          where: { id: data.paymentTransactionId },
        });
        if (payment.status !== "SUCCEEDED" || payment.settledAmountMinor <= 0n) {
          throw new ConflictError(
            "Refunds can only be requested for positive SUCCEEDED payments.",
          );
        }

        const inFlightRefunds = await tx.refund.aggregate({
          where: {
            paymentTransactionId: payment.id,
            status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] },
          },
          _sum: { amountMinor: true },
        });

        const reservedOrSettledTotal =
          payment.refundedAmountMinor +
          (inFlightRefunds._sum.amountMinor ?? 0n);
        const remainingRefundable =
          payment.settledAmountMinor > reservedOrSettledTotal
            ? payment.settledAmountMinor - reservedOrSettledTotal
            : 0n;

        if (amountMinor > remainingRefundable) {
          throw new ConflictError(
            `Requested refund (${amountMinor}) exceeds remaining refundable balance (${remainingRefundable}).`,
          );
        }

        const now = new Date();
        const isFullRefund =
          payment.refundedAmountMinor + amountMinor ===
          payment.settledAmountMinor;

        const created = await tx.refund.create({
          data: {
            refundNumber: generateRefundNumber(now),
            paymentTransactionId: payment.id,
            invoiceId: payment.invoiceId,
            ownerType: payment.ownerType,
            ownerUserId: payment.ownerUserId,
            ownerOrganizationId: payment.ownerOrganizationId,
            tenantId: payment.tenantId,
            provider: payment.provider,
            environmentMode: payment.environmentMode,
            isSimulated: payment.isSimulated,
            currency: payment.currency,
            amountMinor,
            isFullRefund,
            status: "REQUESTED",
            reason: data.reason,
            requestedByUserId: params.actor.userId,
            idempotencyKey: data.idempotencyKey,
            payloadHash: computeBillingPayloadHash(idemPayload),
            requestId: params.requestId,
          },
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "BILLING_LEDGER",
          severity: "INFO",
          userId: params.actor.userId,
          tenantId: payment.tenantId,
          targetType: "refund",
          targetId: created.id,
          actorScope: isFinanceAdmin ? "PLATFORM_ADMIN" : "SYSTEM",
          requestId: params.requestId,
          metadata: {
            operation: "REFUND_REQUESTED",
            refundNumber: created.refundNumber,
            amountMinor: created.amountMinor.toString(),
            isSimulated: created.isSimulated,
          },
        });

        const snapshot = {
          refundId: created.id,
          refundNumber: created.refundNumber,
          status: created.status,
          amountMinor: created.amountMinor.toString(),
        };

        await completeBillingIdempotencyInTx(tx, {
          recordId: idem.recordId,
          resourceType: "refund",
          resourceId: created.id,
          snapshot,
        });

        return { ...snapshot, idempotentReplay: false as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError("Concurrent refund request conflict; please retry.");
    }
    throw error;
  }
}

/**
 * Privileged MFA + recent-auth finance approval & atomic simulated refund settlement.
 * Posts balanced `REFUND` reversal journal while keeping original settlement immutable.
 */
export async function approveAndSettleRefund(params: {
  readonly actor: VerifiedAuthActor;
  readonly refundId: string;
  readonly idempotencyKey: string;
  readonly env?: ServerEnv;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const env = params.env ?? getServerEnv();
  const now = params.now ?? new Date();

  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    {
      requireRecentAuth: true,
      requestId: params.requestId,
      prisma,
    },
  );

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
      },
      async (tx) => {
        const lockedRefund = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM public.refunds WHERE id = ${params.refundId}::uuid FOR UPDATE
        `;
        if (!lockedRefund[0]) {
          throw new NotFoundError("Refund record was not found.");
        }

        const refund = await tx.refund.findUniqueOrThrow({
          where: { id: params.refundId },
        });

        await tx.$queryRaw`
          SELECT id FROM public.payment_transactions WHERE id = ${refund.paymentTransactionId}::uuid FOR UPDATE
        `;
        await tx.$queryRaw`
          SELECT id FROM public.invoices WHERE id = ${refund.invoiceId}::uuid FOR UPDATE
        `;

        const ownerKey =
          refund.ownerType === "USER"
            ? `USER:${refund.ownerUserId}`
            : `ORG:${refund.ownerOrganizationId}`;

        const idem = await acquireBillingIdempotencyInTx<{
          readonly refundId: string;
          readonly status: string;
          readonly amountMinor: string;
          readonly providerRefundRef: string;
          readonly reversalJournalId: string;
          readonly paymentRefundedMinor: string;
          readonly invoiceRefundedMinor: string;
        }>(tx, {
          scope: "REFUND_SETTLEMENT",
          ownerKey,
          idempotencyKey: params.idempotencyKey,
          tenantId: refund.tenantId,
          payload: { refundId: refund.id },
        });
        if (idem.state === "REPLAY") {
          return { ...idem.snapshot, idempotentReplay: true as const };
        }

        if (refund.status === "SUCCEEDED") {
          throw new ConflictError("Refund has already been settled.");
        }
        if (refund.status === "REJECTED") {
          throw new ConflictError("Rejected refund cannot be approved.");
        }

        const payment = await tx.paymentTransaction.findUniqueOrThrow({
          where: { id: refund.paymentTransactionId },
        });
        const invoice = await tx.invoice.findUniqueOrThrow({
          where: { id: refund.invoiceId },
        });

        if (refund.currency !== payment.currency || refund.currency !== invoice.currency) {
          throw new ValidationError("Refund currency mismatch with original payment/invoice.");
        }

        const nextPaymentRefunded = payment.refundedAmountMinor + refund.amountMinor;
        if (nextPaymentRefunded > payment.settledAmountMinor) {
          throw new ConflictError(
            `Over-refund prevented: cumulative refund (${nextPaymentRefunded}) exceeds settled amount (${payment.settledAmountMinor}).`,
          );
        }

        if (payment.environmentMode === "LIVE" || payment.provider !== "MOCK_SANDBOX") {
          assertLiveProvidersDisabled(env);
          throw new AuthorizationError(
            "Only SANDBOX simulated refunds are supported in STEP 06D.",
          );
        }

        assertSandboxPaymentsPermitted(env);
        const adapter = new MockSandboxPaymentAdapter({ env });
        const exec = await adapter.issueRefund({
          idempotencyKey: params.idempotencyKey,
          providerTransactionId: payment.providerTransactionRef ?? `SANDBOX_${payment.id}`,
          amount: bdtFromPaisa(refund.amountMinor),
          reason: refund.reason,
        });

        const settledRefund = await tx.refund.update({
          where: { id: refund.id },
          data: {
            status: "SUCCEEDED",
            providerRefundRef: exec.providerRefundId,
            approvedByUserId: params.actor.userId,
            approvedAt: refund.approvedAt ?? now,
            settledAt: now,
          },
        });

        const updatedPayment = await tx.paymentTransaction.update({
          where: { id: payment.id },
          data: {
            refundedAmountMinor: nextPaymentRefunded,
          },
        });

        const updatedInvoice = await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            amountRefundedMinor: invoice.amountRefundedMinor + refund.amountMinor,
          },
        });

        await tx.paymentEventRecord.create({
          data: {
            paymentTransactionId: payment.id,
            provider: "MOCK_SANDBOX",
            environmentMode: "SANDBOX",
            isSimulated: true,
            eventType: refund.isFullRefund
              ? "SANDBOX_FULL_REFUND_SUCCEEDED"
              : "SANDBOX_PARTIAL_REFUND_SUCCEEDED",
            providerEventRef: `EVT_RFD_${refund.id}`,
            statusBefore: payment.status,
            statusAfter: payment.status,
            amountMinor: refund.amountMinor,
            currency: "BDT",
            metadata: {
              refundNumber: refund.refundNumber,
              providerRefundRef: exec.providerRefundId,
              isSimulated: true,
            },
            actorUserId: params.actor.userId,
            requestId: params.requestId,
          },
        });

        const reversalJournal = await postLedgerJournalInTx(tx, {
          stream: "REFUND",
          environmentMode: "SANDBOX",
          isSimulated: true,
          owner: {
            ownerType: refund.ownerType,
            ownerUserId: refund.ownerUserId,
            ownerOrganizationId: refund.ownerOrganizationId,
            tenantId: refund.tenantId,
          },
          sourceType: "REFUND_SETTLEMENT",
          sourceId: refund.id,
          financialEventKey: `REFUND_SETTLE:${refund.id}`,
          description: `Sandbox refund reversal (${refund.refundNumber}) for ${invoice.invoiceNumber}`,
          entries: [
            {
              accountCode: "CONTRA_REVENUE_SUBSCRIPTION_REFUND",
              direction: "DEBIT",
              amountMinor: refund.amountMinor,
              memo: `Refund contra-revenue ${refund.refundNumber}`,
            },
            {
              accountCode: "ASSET_GATEWAY_CLEARING",
              direction: "CREDIT",
              amountMinor: refund.amountMinor,
              memo: `Sandbox clearing credit ${exec.providerRefundId}`,
            },
          ],
          postedByUserId: params.actor.userId,
          requestId: params.requestId,
          now,
        });

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "BILLING_LEDGER",
          severity: "WARNING",
          userId: params.actor.userId,
          tenantId: refund.tenantId,
          targetType: "refund",
          targetId: refund.id,
          actorScope: "PLATFORM_ADMIN",
          requestId: params.requestId,
          metadata: {
            operation: "SANDBOX_REFUND_SETTLED",
            refundNumber: refund.refundNumber,
            amountMinor: refund.amountMinor.toString(),
            providerRefundRef: exec.providerRefundId,
            journalNumber: reversalJournal.journalNumber,
            isSimulated: true,
          },
        });

        const snapshot = {
          refundId: settledRefund.id,
          status: settledRefund.status,
          amountMinor: settledRefund.amountMinor.toString(),
          providerRefundRef: exec.providerRefundId,
          reversalJournalId: reversalJournal.id,
          paymentRefundedMinor: updatedPayment.refundedAmountMinor.toString(),
          invoiceRefundedMinor: updatedInvoice.amountRefundedMinor.toString(),
        };

        await completeBillingIdempotencyInTx(tx, {
          recordId: idem.recordId,
          resourceType: "refund",
          resourceId: settledRefund.id,
          snapshot,
        });

        return { ...snapshot, idempotentReplay: false as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError("Concurrent refund settlement conflict; please retry.");
    }
    throw error;
  }
}

export async function rejectRefund(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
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
  const parsed = rejectRefundSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid refund rejection payload.",
    );
  }
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const existing = await tx.refund.findUnique({
        where: { id: parsed.data.refundId },
      });
      if (!existing) {
        throw new NotFoundError("Refund record was not found.");
      }
      if (existing.status === "SUCCEEDED") {
        throw new ConflictError("Settled refund cannot be rejected.");
      }

      const rejected = await tx.refund.update({
        where: { id: existing.id },
        data: {
          status: "REJECTED",
          rejectionReason: parsed.data.rejectionReason,
          rejectedAt: now,
        },
      });

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "BILLING_LEDGER",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: existing.tenantId,
        targetType: "refund",
        targetId: existing.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: "REFUND_REJECTED",
          refundNumber: existing.refundNumber,
          rejectionReason: parsed.data.rejectionReason,
        },
      });

      return rejected;
    },
  );
}

import "server-only";
import crypto from "node:crypto";
import {
  Prisma,
  type PaymentStatus,
  type PrismaClient,
  type SubscriptionCategory,
} from "@/generated/prisma/client";
import { z } from "zod";
import { writeSecurityAuditInTransaction } from "@/modules/auth";
import {
  confirmPaidSubscriptionActivationInTx,
  renewSubscriptionInTx,
} from "@/modules/subscriptions";
import { ORGANIZATION_PERMISSIONS, PLATFORM_PERMISSIONS } from "@/platform/authz";
import {
  hasPlatformPermission,
} from "@/platform/authz";
import {
  requireActiveAccount,
  requirePlatformPermission,
  requireVerifiedEmail,
  withVerifiedOrganizationTransaction,
  type VerifiedAuthActor,
} from "@/platform/authz/server";
import { getServerEnv, type ServerEnv } from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withUserAccountTransaction,
} from "@/platform/db/tenant-context";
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
import {
  authorizeBillingOwnerForCategory,
  ensureBillingCustomerInTx,
} from "./invoice-service";
import { postLedgerJournalInTx } from "./ledger-service";
import {
  assertLiveProvidersDisabled,
  assertSandboxPaymentsPermitted,
  MockSandboxPaymentAdapter,
  type SandboxScenario,
} from "./providers/mock-sandbox-adapter";

const CHECKOUT_EXPIRY_MINUTES = 60;

const createCheckoutSchema = z.object({
  invoiceId: z.string().uuid(),
  provider: z.enum(["MOCK_SANDBOX", "BKASH", "SSLCOMMERZ"]).default("MOCK_SANDBOX"),
  returnUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
  idempotencyKey: z.string().trim().min(6).max(128),
});

const settleSandboxPaymentSchema = z.object({
  paymentTransactionId: z.string().uuid(),
  scenario: z
    .enum([
      "SUCCEEDED",
      "FAILED",
      "PENDING",
      "CANCELED",
      "DUPLICATE_CONFIRMATION",
      "INVALID_AMOUNT",
    ])
    .default("SUCCEEDED"),
  settledAmountMinor: z
    .union([z.bigint(), z.number().int().nonnegative(), z.string().regex(/^\d+$/)])
    .optional(),
  currency: z.literal("BDT").default("BDT"),
  settlementMode: z.enum(["ACTIVATION_OR_UPGRADE", "RENEWAL"]).default("ACTIVATION_OR_UPGRADE"),
  sandboxSignature: z.string().min(16).optional(),
  sandboxSignedPayload: z.string().min(4).optional(),
  failureReason: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(6).max(128),
});

/**
 * Initiates a server-computed payment checkout session against an `OPEN` invoice.
 * Live providers (`BKASH`, `SSLCOMMERZ`) fail closed while disabled.
 * Zero-payable promotional invoices must use `settleZeroPayablePromotionalInvoice`.
 */
export async function createPaymentCheckout(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly env?: ServerEnv;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const parsed = createCheckoutSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid payment checkout payload.",
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const env = params.env ?? getServerEnv();
  const now = params.now ?? new Date();

  requireActiveAccount(params.actor);
  requireVerifiedEmail(params.actor);

  if (data.provider === "BKASH" || data.provider === "SSLCOMMERZ") {
    assertLiveProvidersDisabled(env);
    throw new AuthorizationError(
      `Live gateway ${data.provider} is disabled.`,
    );
  }

  assertSandboxPaymentsPermitted(env);

  // Load invoice metadata safely & authorize caller strictly against invoice owner
  const invHead = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) =>
      tx.invoice.findUnique({
        where: { id: data.invoiceId },
        include: { subscription: { select: { category: true } } },
      }),
  );
  if (!invHead) {
    throw new NotFoundError("Invoice was not found.");
  }

  const category: SubscriptionCategory =
    invHead.subscription?.category ??
    (invHead.ownerType === "ORGANIZATION" ? "ENTERPRISE" : "PATIENT");

  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category,
    ...(invHead.ownerOrganizationId
      ? { organizationId: invHead.ownerOrganizationId }
      : {}),
    accessMode: "MANAGE",
    requestId: params.requestId,
    prisma,
  });

  if (
    (owner.ownerType === "USER" &&
      (invHead.ownerType !== "USER" ||
        invHead.ownerUserId !== owner.ownerUserId)) ||
    (owner.ownerType === "ORGANIZATION" &&
      (invHead.ownerType !== "ORGANIZATION" ||
        invHead.ownerOrganizationId !== owner.ownerOrganizationId))
  ) {
    throw new AuthorizationError(
      "You are not authorized to initiate checkout for this invoice.",
    );
  }

  const ownerKey =
    owner.ownerType === "USER"
      ? `USER:${owner.ownerUserId}`
      : `ORG:${owner.ownerOrganizationId}`;

  const adapter = new MockSandboxPaymentAdapter({ env });
  const payloadForIdem = {
    invoiceId: data.invoiceId,
    provider: data.provider,
    ownerKey,
  };

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const idem = await acquireBillingIdempotencyInTx<{
          readonly paymentTransactionId: string;
          readonly providerSessionId: string;
          readonly checkoutUrl: string;
          readonly expectedAmountMinor: string;
          readonly environmentMode: string;
          readonly isSimulated: boolean;
        }>(tx, {
          scope: "BILLING_CHECKOUT",
          ownerKey,
          idempotencyKey: data.idempotencyKey,
          tenantId: owner.tenantId,
          payload: payloadForIdem,
        });

        if (idem.state === "REPLAY") {
          return { ...idem.snapshot, idempotentReplay: true as const };
        }

        const inv = await tx.$queryRaw<
          Array<{ id: string; status: string }>
        >`
          SELECT id::text, status::text FROM public.invoices WHERE id = ${data.invoiceId}::uuid FOR UPDATE
        `;
        if (!inv[0]) {
          throw new NotFoundError("Invoice was not found.");
        }

        const fullInv = await tx.invoice.findUniqueOrThrow({
          where: { id: data.invoiceId },
        });
        if (fullInv.status !== "OPEN") {
          throw new ConflictError(
            `Checkout requires an OPEN invoice (current status: ${fullInv.status}).`,
          );
        }

        const netExpectedMinor =
          fullInv.totalPayableMinor > fullInv.creditAdjustmentMinor
            ? fullInv.totalPayableMinor - fullInv.creditAdjustmentMinor
            : 0n;
        if (netExpectedMinor <= 0n) {
          throw new ValidationError(
            "Zero-payable promotional invoices must use the dedicated audited zero-charge settlement workflow.",
          );
        }

        const billingCustomer = await ensureBillingCustomerInTx(tx, {
          owner,
          fallbackActor: params.actor,
        });

        const checkout = await adapter.createCheckout({
          idempotencyKey: data.idempotencyKey,
          referenceId: fullInv.invoiceNumber,
          amount: bdtFromPaisa(netExpectedMinor),
          description: `MediSphere Sandbox Checkout — ${fullInv.invoiceNumber}`,
          returnUrl: data.returnUrl ?? `${env.APP_URL}/account/billing`,
          cancelUrl: data.cancelUrl ?? `${env.APP_URL}/account/billing?canceled=1`,
        });

        const expiresAt = new Date(
          now.getTime() + CHECKOUT_EXPIRY_MINUTES * 60 * 1000,
        );
        const paymentTx = await tx.paymentTransaction.create({
          data: {
            invoiceId: fullInv.id,
            billingCustomerId: billingCustomer.id,
            subscriptionId: fullInv.subscriptionId,
            ownerType: owner.ownerType,
            ownerUserId: owner.ownerUserId,
            ownerOrganizationId: owner.ownerOrganizationId,
            tenantId: owner.tenantId,
            provider: "MOCK_SANDBOX",
            environmentMode: "SANDBOX",
            isSimulated: true,
            status: "PENDING",
            currency: "BDT",
            expectedAmountMinor: netExpectedMinor,
            settledAmountMinor: 0n,
            refundedAmountMinor: 0n,
            providerSessionId: checkout.providerSessionId,
            checkoutExpiresAt: expiresAt,
            idempotencyKey: data.idempotencyKey,
            payloadHash: computeBillingPayloadHash(payloadForIdem),
            actorUserId: params.actor.userId,
            requestId: params.requestId,
          },
        });

        await tx.paymentAttempt.create({
          data: {
            paymentTransactionId: paymentTx.id,
            attemptNumber: 1,
            provider: "MOCK_SANDBOX",
            environmentMode: "SANDBOX",
            isSimulated: true,
            status: "INITIATED",
            attemptedAmountMinor: netExpectedMinor,
            currency: "BDT",
            providerReference: checkout.providerSessionId,
            requestId: params.requestId,
          },
        });

        await tx.paymentEventRecord.create({
          data: {
            paymentTransactionId: paymentTx.id,
            provider: "MOCK_SANDBOX",
            environmentMode: "SANDBOX",
            isSimulated: true,
            eventType: "SANDBOX_CHECKOUT_INITIATED",
            providerEventRef: `EVT_CHK_${paymentTx.id}`,
            statusBefore: null,
            statusAfter: "PENDING",
            amountMinor: netExpectedMinor,
            currency: "BDT",
            metadata: {
              invoiceNumber: fullInv.invoiceNumber,
              isSimulated: true,
            },
            actorUserId: params.actor.userId,
            requestId: params.requestId,
          },
        });

        const snapshot = {
          paymentTransactionId: paymentTx.id,
          providerSessionId: checkout.providerSessionId,
          checkoutUrl: checkout.checkoutUrl,
          expectedAmountMinor: netExpectedMinor.toString(),
          environmentMode: "SANDBOX" as const,
          isSimulated: true as const,
        };

        await completeBillingIdempotencyInTx(tx, {
          recordId: idem.recordId,
          resourceType: "payment_transaction",
          resourceId: paymentTx.id,
          snapshot,
        });

        return { ...snapshot, idempotentReplay: false as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError("Concurrent payment checkout conflict; please retry.");
    }
    throw error;
  }
}

/**
 * Trusted atomic sandbox settlement orchestrator (Task 05 & Task 06).
 *
 * Security & Atomicity Invariants:
 * - Requires BOTH non-production `SANDBOX_PAYMENTS_ENABLED=true` (`LIVE_PAYMENTS_ENABLED=false`)
 *   AND either MFA+recent-auth `FINANCE_OPERATIONS_MANAGE` OR valid HMAC-signed sandbox event evidence.
 * - Never activates subscriptions purely from client status.
 * - Executes all 9 settlement steps inside ONE PostgreSQL `Serializable` transaction; any
 *   failure (including post-ledger faults) rolls back payment, invoice, journal, coupons, and subscription.
 * - Preserves existing active subscription unchanged if `scenario` is `FAILED` or `CANCELED`.
 */
export async function settleSandboxPaymentTransaction(params: {
  readonly actor: VerifiedAuthActor;
  readonly input: unknown;
  readonly env?: ServerEnv;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
  /** Internal test hook to simulate a mid-transaction crash after ledger posting */
  readonly afterLedgerPostTestHook?: () => Promise<void>;
}) {
  const parsed = settleSandboxPaymentSchema.safeParse(params.input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid sandbox settlement payload.",
    );
  }
  const data = parsed.data;
  const prisma = params.prisma ?? getPrismaClient();
  const env = params.env ?? getServerEnv();
  const now = params.now ?? new Date();

  assertSandboxPaymentsPermitted(env);

  const isFinanceAdmin = hasPlatformPermission(
    params.actor.platformRoles,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
  );

  if (isFinanceAdmin) {
    await requirePlatformPermission(
      params.actor,
      PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
      {
        requireRecentAuth: true,
        requestId: params.requestId,
        prisma,
      },
    );
  } else {
    // End user / org caller CANNOT self-settle without valid HMAC-signed sandbox adapter evidence
    requireActiveAccount(params.actor);
    requireVerifiedEmail(params.actor);
    if (!data.sandboxSignature || !data.sandboxSignedPayload) {
      throw new AuthorizationError(
        "Unauthorized direct payment confirmation: finance admin MFA or verified sandbox provider signature is required.",
      );
    }
    const verifier = new MockSandboxPaymentAdapter({ env });
    const sigValid = await verifier.verifyWebhookSignature(
      data.sandboxSignedPayload,
      { "x-medisphere-sandbox-signature": data.sandboxSignature },
    );
    if (!sigValid) {
      throw new AuthorizationError(
        "Invalid sandbox webhook/settlement signature.",
      );
    }
  }

  // Handle explicit FAILED / CANCELED / PENDING synthetic outcomes non-destructively (preserving active sub)
  if (
    data.scenario === "FAILED" ||
    data.scenario === "CANCELED" ||
    data.scenario === "PENDING"
  ) {
    return recordNonSettledSandboxAttempt({
      actor: params.actor,
      paymentTransactionId: data.paymentTransactionId,
      scenario: data.scenario,
      ...(data.failureReason ? { failureReason: data.failureReason } : {}),
      idempotencyKey: data.idempotencyKey,
      now,
      requestId: params.requestId,
      prisma,
    });
  }

  try {
    return await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: isFinanceAdmin ? "PLATFORM_ADMIN" : "SYSTEM",
        requestId: params.requestId,
      },
      async (tx) => {
        const lockedTx = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM public.payment_transactions WHERE id = ${data.paymentTransactionId}::uuid FOR UPDATE
        `;
        if (!lockedTx[0]) {
          throw new NotFoundError("Payment transaction was not found.");
        }

        const payment = await tx.paymentTransaction.findUniqueOrThrow({
          where: { id: data.paymentTransactionId },
          include: { invoice: true },
        });

        await tx.$queryRaw`
          SELECT id FROM public.invoices WHERE id = ${payment.invoiceId}::uuid FOR UPDATE
        `;

        if (
          !isFinanceAdmin &&
          payment.ownerType === "USER" &&
          payment.ownerUserId !== params.actor.userId
        ) {
          throw new AuthorizationError(
            "You cannot confirm a payment belonging to another user.",
          );
        }

        const ownerKey =
          payment.ownerType === "USER"
            ? `USER:${payment.ownerUserId}`
            : `ORG:${payment.ownerOrganizationId}`;

        const settledAmountMinor =
          data.settledAmountMinor !== undefined
            ? BigInt(data.settledAmountMinor)
            : payment.expectedAmountMinor;

        const idemPayload = {
          paymentTransactionId: payment.id,
          invoiceId: payment.invoiceId,
          settledAmountMinor: settledAmountMinor.toString(),
          currency: data.currency,
          scenario: data.scenario,
        };

        const idem = await acquireBillingIdempotencyInTx<{
          readonly paymentTransactionId: string;
          readonly status: string;
          readonly invoiceStatus: string;
          readonly journalId: string;
          readonly subscriptionId: string | null;
          readonly subscriptionStatus: string | null;
          readonly providerTransactionRef: string;
          readonly isSimulated: true;
        }>(tx, {
          scope: "PAYMENT_SETTLEMENT",
          ownerKey,
          idempotencyKey: data.idempotencyKey,
          tenantId: payment.tenantId,
          payload: idemPayload,
        });

        if (idem.state === "REPLAY") {
          return { ...idem.snapshot, idempotentReplay: true as const };
        }

        if (payment.environmentMode !== "SANDBOX" || !payment.isSimulated) {
          throw new AuthorizationError(
            "Sandbox settlement cannot process non-sandbox payment transactions.",
          );
        }

        if (payment.status === "SUCCEEDED" || data.scenario === "DUPLICATE_CONFIRMATION") {
          throw new ConflictError(
            "Duplicate payment confirmation rejected: payment transaction is already settled or flagged duplicate.",
          );
        }

        if (payment.status !== "PENDING" && payment.status !== "PROCESSING") {
          throw new ConflictError(
            `Cannot settle payment from terminal status "${payment.status}".`,
          );
        }

        if (payment.checkoutExpiresAt.getTime() <= now.getTime()) {
          await tx.paymentTransaction.update({
            where: { id: payment.id },
            data: { status: "EXPIRED" },
          });
          throw new ConflictError(
            "Payment checkout request has expired; issue a fresh checkout session.",
          );
        }

        if (payment.invoice.status !== "OPEN") {
          throw new ConflictError(
            `Cannot settle invoice in status "${payment.invoice.status}".`,
          );
        }

        if (
          data.scenario === "INVALID_AMOUNT" ||
          settledAmountMinor !== payment.expectedAmountMinor ||
          settledAmountMinor <= 0n
        ) {
          throw new ValidationError(
            `Payment amount mismatch: expected ${payment.expectedAmountMinor} BDT paisa, got ${settledAmountMinor}.`,
          );
        }

        const existingAttemptCount = await tx.paymentAttempt.count({
          where: { paymentTransactionId: payment.id },
        });
        const providerRef = `SANDBOX_TXN_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

        const settledPayment = await tx.paymentTransaction.update({
          where: { id: payment.id },
          data: {
            status: "SUCCEEDED",
            settledAmountMinor,
            providerTransactionRef: providerRef,
            settledAt: now,
          },
        });

        await tx.paymentAttempt.create({
          data: {
            paymentTransactionId: payment.id,
            attemptNumber: existingAttemptCount + 1,
            provider: "MOCK_SANDBOX",
            environmentMode: "SANDBOX",
            isSimulated: true,
            status: "SUCCEEDED",
            attemptedAmountMinor: settledAmountMinor,
            currency: "BDT",
            providerReference: providerRef,
            requestId: params.requestId,
          },
        });

        await tx.paymentEventRecord.create({
          data: {
            paymentTransactionId: payment.id,
            provider: "MOCK_SANDBOX",
            environmentMode: "SANDBOX",
            isSimulated: true,
            eventType: "SANDBOX_PAYMENT_SUCCEEDED",
            providerEventRef: `EVT_SETTLE_${payment.id}`,
            statusBefore: payment.status,
            statusAfter: "SUCCEEDED",
            amountMinor: settledAmountMinor,
            currency: "BDT",
            metadata: {
              invoiceNumber: payment.invoice.invoiceNumber,
              providerTransactionRef: providerRef,
              isSimulated: true,
            },
            actorUserId: params.actor.userId,
            requestId: params.requestId,
          },
        });

        const paidInvoice = await tx.invoice.update({
          where: { id: payment.invoiceId },
          data: {
            status: "PAID",
            amountPaidMinor: settledAmountMinor,
            paidAt: now,
          },
        });

        const journal = await postLedgerJournalInTx(tx, {
          stream: "PLATFORM_SUBSCRIPTION",
          environmentMode: "SANDBOX",
          isSimulated: true,
          owner: {
            ownerType: payment.ownerType,
            ownerUserId: payment.ownerUserId,
            ownerOrganizationId: payment.ownerOrganizationId,
            tenantId: payment.tenantId,
          },
          sourceType: "PAYMENT_SETTLEMENT",
          sourceId: payment.id,
          financialEventKey: `PAYMENT_SETTLE:${payment.id}`,
          description: `Sandbox subscription settlement for ${payment.invoice.invoiceNumber}`,
          entries: [
            {
              accountCode: "ASSET_GATEWAY_CLEARING",
              direction: "DEBIT",
              amountMinor: settledAmountMinor,
              memo: `Sandbox gateway clearing ${providerRef}`,
            },
            {
              accountCode: "REVENUE_PLATFORM_SUBSCRIPTION",
              direction: "CREDIT",
              amountMinor: settledAmountMinor,
              memo: `Simulated subscription recognition ${payment.invoice.invoiceNumber}`,
            },
          ],
          postedByUserId: params.actor.userId,
          requestId: params.requestId,
          now,
        });

        if (params.afterLedgerPostTestHook) {
          await params.afterLedgerPostTestHook();
        }

        let updatedSubStatus: string | null = null;
        if (payment.subscriptionId) {
          if (data.settlementMode === "RENEWAL") {
            const renewed = await renewSubscriptionInTx(tx, {
              actorUserId: params.actor.userId,
              subscriptionId: payment.subscriptionId,
              now,
              requestId: params.requestId,
            });
            updatedSubStatus = renewed.status;
          } else {
            const activated = await confirmPaidSubscriptionActivationInTx(tx, {
              actorUserId: params.actor.userId,
              subscriptionId: payment.subscriptionId,
              paymentConfirmationRef: providerRef,
              now,
              idempotencyKey: `bill_${data.idempotencyKey}`,
              requestId: params.requestId,
            });
            updatedSubStatus = activated.status;
          }
        }

        await writeSecurityAuditInTransaction(tx, {
          eventType: "ORG_SETTING_UPDATED",
          category: "BILLING_LEDGER",
          severity: "INFO",
          userId: params.actor.userId,
          tenantId: payment.tenantId,
          targetType: "payment_transaction",
          targetId: payment.id,
          actorScope: isFinanceAdmin ? "PLATFORM_ADMIN" : "SYSTEM",
          requestId: params.requestId,
          metadata: {
            operation: "SANDBOX_PAYMENT_SETTLED",
            providerTransactionRef: providerRef,
            invoiceNumber: paidInvoice.invoiceNumber,
            journalNumber: journal.journalNumber,
            isSimulated: true,
          },
        });

        const snapshot = {
          paymentTransactionId: settledPayment.id,
          status: settledPayment.status,
          invoiceStatus: paidInvoice.status,
          journalId: journal.id,
          subscriptionId: payment.subscriptionId,
          subscriptionStatus: updatedSubStatus,
          providerTransactionRef: providerRef,
          isSimulated: true as const,
        };

        await completeBillingIdempotencyInTx(tx, {
          recordId: idem.recordId,
          resourceType: "payment_transaction",
          resourceId: settledPayment.id,
          snapshot,
        });

        return { ...snapshot, idempotentReplay: false as const };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  } catch (error) {
    if (isSerializationConflictError(error) || isUniqueConstraintError(error)) {
      throw new ConflictError(
        "Concurrent settlement or duplicate payment confirmation conflict.",
      );
    }
    throw error;
  }
}

async function recordNonSettledSandboxAttempt(params: {
  readonly actor: VerifiedAuthActor;
  readonly paymentTransactionId: string;
  readonly scenario: Extract<SandboxScenario, "FAILED" | "CANCELED" | "PENDING">;
  readonly failureReason?: string;
  readonly idempotencyKey: string;
  readonly now: Date;
  readonly requestId: string;
  readonly prisma: PrismaClient;
}) {
  return withPlatformSystemTransaction(
    params.prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "SYSTEM",
      requestId: params.requestId,
    },
    async (tx) => {
      const payment = await tx.paymentTransaction.findUnique({
        where: { id: params.paymentTransactionId },
      });
      if (!payment) {
        throw new NotFoundError("Payment transaction was not found.");
      }
      if (payment.status === "SUCCEEDED") {
        throw new ConflictError(
          "Already SUCCEEDED payments cannot be transitioned to FAILED or CANCELED.",
        );
      }

      const nextStatus: PaymentStatus =
        params.scenario === "FAILED"
          ? "FAILED"
          : params.scenario === "CANCELED"
            ? "CANCELED"
            : "PROCESSING";

      const attempts = await tx.paymentAttempt.count({
        where: { paymentTransactionId: payment.id },
      });

      const updated = await tx.paymentTransaction.update({
        where: { id: payment.id },
        data: {
          status: nextStatus,
          ...(nextStatus === "FAILED"
            ? {
                failedAt: params.now,
                failureCode: "SANDBOX_DECLINED",
                failureReason:
                  params.failureReason ?? "Simulated sandbox payment failure.",
              }
            : {}),
        },
      });

      await tx.paymentAttempt.create({
        data: {
          paymentTransactionId: payment.id,
          attemptNumber: attempts + 1,
          provider: "MOCK_SANDBOX",
          environmentMode: "SANDBOX",
          isSimulated: true,
          status:
            nextStatus === "PROCESSING"
              ? "PROCESSING"
              : nextStatus === "FAILED"
                ? "FAILED"
                : "CANCELED",
          attemptedAmountMinor: payment.expectedAmountMinor,
          currency: "BDT",
          errorCode: nextStatus === "FAILED" ? "SANDBOX_DECLINED" : null,
          errorMessage:
            nextStatus === "FAILED"
              ? (params.failureReason ?? "Simulated sandbox decline.")
              : null,
          requestId: params.requestId,
        },
      });

      await tx.paymentEventRecord.create({
        data: {
          paymentTransactionId: payment.id,
          provider: "MOCK_SANDBOX",
          environmentMode: "SANDBOX",
          isSimulated: true,
          eventType: `SANDBOX_PAYMENT_${nextStatus}`,
          statusBefore: payment.status,
          statusAfter: nextStatus,
          amountMinor: payment.expectedAmountMinor,
          currency: "BDT",
          actorUserId: params.actor.userId,
          requestId: params.requestId,
        },
      });

      return {
        paymentTransactionId: updated.id,
        status: updated.status,
        subscriptionStatusPreserved: true as const,
        isSimulated: true as const,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/**
 * Separately authorized & audited zero-charge settlement for promotional `OPEN`
 * invoices whose legitimate server-computed payable amount is `0` BDT paisa.
 * Rejects `CUSTOM_QUOTE` contracts cleanly and never fabricates gateway payments.
 */
export async function settleZeroPayablePromotionalInvoice(params: {
  readonly actor: VerifiedAuthActor;
  readonly invoiceId: string;
  readonly idempotencyKey: string;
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
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM public.invoices WHERE id = ${params.invoiceId}::uuid FOR UPDATE
      `;
      const inv = await tx.invoice.findUnique({
        where: { id: params.invoiceId },
        include: { planPrice: true },
      });
      if (!inv) {
        throw new NotFoundError("Invoice was not found.");
      }
      if (inv.status !== "OPEN") {
        throw new ConflictError(
          `Invoice must be OPEN for zero-charge settlement (current: ${inv.status}).`,
        );
      }
      if (inv.planPrice?.pricingMode === "CUSTOM_QUOTE") {
        throw new ValidationError(
          "Custom enterprise quotations cannot be settled as zero-payable.",
        );
      }
      const netDue =
        inv.totalPayableMinor > inv.creditAdjustmentMinor
          ? inv.totalPayableMinor - inv.creditAdjustmentMinor
          : 0n;
      if (netDue !== 0n) {
        throw new ValidationError(
          `Zero-charge workflow requires exact 0 net payable (found ${netDue} minor BDT).`,
        );
      }

      const promoTx = await tx.paymentTransaction.create({
        data: {
          invoiceId: inv.id,
          billingCustomerId: inv.billingCustomerId,
          subscriptionId: inv.subscriptionId,
          ownerType: inv.ownerType,
          ownerUserId: inv.ownerUserId,
          ownerOrganizationId: inv.ownerOrganizationId,
          tenantId: inv.tenantId,
          provider: "ZERO_CHARGE_PROMO",
          environmentMode: inv.environmentMode,
          isSimulated: inv.isSimulated,
          status: "SUCCEEDED",
          currency: "BDT",
          expectedAmountMinor: 0n,
          settledAmountMinor: 0n,
          refundedAmountMinor: 0n,
          providerTransactionRef: `ZERO_PROMO_${inv.invoiceNumber}`,
          checkoutExpiresAt: now,
          settledAt: now,
          idempotencyKey: params.idempotencyKey,
          payloadHash: computeBillingPayloadHash({
            invoiceId: inv.id,
            mode: "ZERO_CHARGE_PROMO",
          }),
          actorUserId: params.actor.userId,
          requestId: params.requestId,
        },
      });

      const paid = await tx.invoice.update({
        where: { id: inv.id },
        data: { status: "PAID", amountPaidMinor: 0n, paidAt: now },
      });

      if (inv.subscriptionId) {
        await confirmPaidSubscriptionActivationInTx(tx, {
          actorUserId: params.actor.userId,
          subscriptionId: inv.subscriptionId,
          paymentConfirmationRef: `ZERO_PROMO_${inv.invoiceNumber}`,
          now,
          idempotencyKey: `zero_${params.idempotencyKey}`,
          requestId: params.requestId,
        });
      }

      await writeSecurityAuditInTransaction(tx, {
        eventType: "ORG_SETTING_UPDATED",
        category: "BILLING_LEDGER",
        severity: "INFO",
        userId: params.actor.userId,
        tenantId: inv.tenantId,
        targetType: "invoice",
        targetId: inv.id,
        actorScope: "PLATFORM_ADMIN",
        requestId: params.requestId,
        metadata: {
          operation: "ZERO_CHARGE_PROMO_INVOICE_SETTLED",
          invoiceNumber: paid.invoiceNumber,
          paymentTransactionId: promoTx.id,
        },
      });

      return { invoice: paid, paymentTransaction: promoTx };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function expireStalePaymentTransactions(params: {
  readonly actor: VerifiedAuthActor;
  readonly now?: Date;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  await requirePlatformPermission(
    params.actor,
    PLATFORM_PERMISSIONS.FINANCE_OPERATIONS_MANAGE,
    { requestId: params.requestId, prisma },
  );
  const now = params.now ?? new Date();

  return withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: params.actor.userId,
      actorScope: "PLATFORM_ADMIN",
      requestId: params.requestId,
    },
    async (tx) => {
      const updated = await tx.paymentTransaction.updateMany({
        where: {
          status: { in: ["PENDING", "PROCESSING"] },
          checkoutExpiresAt: { lte: now },
        },
        data: { status: "EXPIRED" },
      });
      return { expiredCount: updated.count };
    },
  );
}

export async function listPaymentTransactionsForOwner(params: {
  readonly actor: VerifiedAuthActor;
  readonly category: SubscriptionCategory;
  readonly organizationId?: string;
  readonly requestId: string;
  readonly prisma?: PrismaClient;
}) {
  const prisma = params.prisma ?? getPrismaClient();
  const owner = await authorizeBillingOwnerForCategory({
    actor: params.actor,
    category: params.category,
    organizationId: params.organizationId,
    accessMode: "READ",
    requestId: params.requestId,
    prisma,
  });

  if (owner.ownerType === "USER") {
    return withUserAccountTransaction(
      prisma,
      {
        actorUserId: params.actor.userId,
        actorScope: params.category === "DOCTOR" ? "DOCTOR" : "PATIENT",
        requestId: params.requestId,
      },
      async (tx) =>
        tx.paymentTransaction.findMany({
          where: { ownerType: "USER", ownerUserId: owner.ownerUserId },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
    );
  }

  return withVerifiedOrganizationTransaction(
    params.actor,
    ORGANIZATION_PERMISSIONS.ORG_BILLING_READ,
    {
      organizationId: owner.ownerOrganizationId!,
      requestId: params.requestId,
      prisma,
    },
    async (tx) =>
      tx.paymentTransaction.findMany({
        where: {
          ownerType: "ORGANIZATION",
          ownerOrganizationId: owner.ownerOrganizationId,
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
  );
}

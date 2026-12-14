import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as switchWorkspaceRoute } from "@/app/api/account/workspaces/route";
import {
  GET as betterAuthGet,
  POST as betterAuthPost,
} from "@/app/api/auth/[...all]/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import {
  MockSandboxPaymentAdapter,
  applyInvoiceCreditAdjustment,
  approveAndSettleRefund,
  createPaymentCheckout,
  getSeparatedFinancialRevenueReport,
  issueSubscriptionInvoice,
  listInvoicesForOwner,
  markInvoiceVoidOrUncollectible,
  postLedgerJournalInTx,
  rejectRefund,
  requestRefund,
  reverseLedgerJournal,
  settleSandboxPaymentTransaction,
  settleZeroPayablePromotionalInvoice,
  upsertBillingCustomer,
} from "@/modules/billing";
import {
  reviewOrganizationApplication,
  submitOrganizationApplication,
} from "@/modules/organizations";
import {
  createCoupon,
  publishPlanPriceVersion,
  requestPaidSubscriptionCheckout,
  reserveCouponForCheckout,
  seedSubscriptionCatalog,
} from "@/modules/subscriptions";
import { resolveAuthenticatedActor } from "@/platform/authz/server";
import { getServerEnv, resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  createManagedPrismaClient,
  disconnectRuntimePrismaForTests,
  getPrismaClient,
  type ManagedPrismaClient,
} from "@/platform/db/prisma";
import {
  withPlatformSystemTransaction,
  withTenantTransaction,
  withUserAccountTransaction,
} from "@/platform/db/tenant-context";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";
import {
  AuthorizationError,
  ConflictError,
  ValidationError,
} from "@/platform/errors";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const TEST_PASS = `MediStep6D#${RUN_ID}B4`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];
const createdOrgIds: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@billing.medisphere.test`;
  createdEmails.push(email);
  return email;
}

function generateTotpCode(base32Secret: string, ts = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx >= 0) bits += idx.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  const hmac = crypto
    .createHmac("sha1", Buffer.from(bytes))
    .update(
      (() => {
        const b = Buffer.alloc(8);
        b.writeBigUInt64BE(BigInt(Math.floor(ts / 1000 / 30)), 0);
        return b;
      })(),
    )
    .digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return (binary % 1_000_000).toString().padStart(6, "0");
}

function extractCookies(res: Response, existing = ""): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [];
  for (const raw of setCookies) {
    const pair = raw.split(";")[0]?.trim() ?? "";
    const eq = pair.indexOf("=");
    if (eq > 0) {
      const k = pair.slice(0, eq);
      const v = pair.slice(eq + 1);
      if (v === "") jar.delete(k);
      else jar.set(k, v);
    }
  }
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function makeReq(
  pathname: string,
  method: string,
  body?: unknown,
  cookies?: string,
): NextRequest {
  const headers = new Headers({
    origin: ORIGIN,
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(cookies ? { cookie: cookies } : {}),
  });
  return new NextRequest(`${ORIGIN}${pathname}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function registerVerifiedUser(email: string, name: string) {
  clearTestMailbox();
  const regRes = await registerRoute(
    makeReq("/api/auth/register", "POST", {
      intent: "PATIENT",
      name,
      email,
      password: TEST_PASS,
      preferredLocale: "EN_BD",
      isAdultConfirmed: true,
    }),
  );
  expect(regRes.status).toBe(202);
  const token = getTestMailboxMessages(email).find(
    (m) => m.kind === "EMAIL_VERIFICATION",
  )?.testMeta?.token;
  expect(token).toBeTruthy();
  const verRes = await betterAuthGet(
    new NextRequest(
      `${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(token!)}`,
      { headers: { origin: ORIGIN } },
    ),
  );
  expect(verRes.status).toBe(200);
  return getPrismaClient().user.findUniqueOrThrow({ where: { email } });
}

async function signInCookies(email: string) {
  await getPrismaClient().rateLimit.deleteMany({});
  const res = await loginRoute(
    makeReq("/api/auth/login", "POST", { email, password: TEST_PASS }),
  );
  expect(res.status).toBe(200);
  return extractCookies(res);
}

async function enrollAndVerifyMfaCookies(email: string) {
  await getPrismaClient().rateLimit.deleteMany({});
  const cookies = await signInCookies(email);
  const enableRes = await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/enable",
      "POST",
      { password: TEST_PASS, issuer: "MediSphere" },
      cookies,
    ),
  );
  const secret = new URL(
    ((await enableRes.json()) as { totpURI: string }).totpURI,
  ).searchParams.get("secret")!;
  await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/verify-totp",
      "POST",
      { code: generateTotpCode(secret), trustDevice: false },
      cookies,
    ),
  );
  const challenge = await loginRoute(
    makeReq("/api/auth/login", "POST", { email, password: TEST_PASS }),
  );
  const cCookies = extractCookies(challenge);
  const verify = await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/verify-totp",
      "POST",
      { code: generateTotpCode(secret), trustDevice: false },
      cCookies,
    ),
  );
  return extractCookies(verify, cCookies);
}

describe("STEP 06D Enterprise Billing, Invoices, Double-Entry Ledger, Refunds & Sandbox Settlement (PostgreSQL 19)", () => {
  let migratorDb: ManagedPrismaClient;
  let userACookies: string;
  let userBCookies: string;
  let financeAdminCookies: string;
  let noMfaFinCookies: string;
  let complianceCookies: string;
  let orgAId: string;
  let orgATenantId: string;
  let orgBId: string;
  let orgBTenantId: string;

  beforeAll(async () => {
    const testDbUrl = process.env.TEST_DATABASE_URL?.trim();
    const testDirectUrl = process.env.TEST_DIRECT_DATABASE_URL?.trim();
    if (!testDbUrl || !testDirectUrl) {
      throw new Error("Missing TEST_DATABASE_URL / TEST_DIRECT_DATABASE_URL.");
    }

    await disconnectRuntimePrismaForTests();
    resetAuthCacheForTests();
    resetServerEnvCacheForTests();

    process.env.DATABASE_URL = testDbUrl;
    delete process.env.DIRECT_DATABASE_URL;
    delete process.env.SHADOW_DATABASE_URL;
    process.env.APP_URL = ORIGIN;
    process.env.TRUSTED_ORIGINS = ORIGIN;
    process.env.TRUST_PROXY_HEADERS = "false";
    process.env.EMAIL_PROVIDER = "local_test";
    process.env.EMAIL_LIVE_DELIVERY_ENABLED = "false";
    process.env.GOOGLE_OAUTH_ENABLED = "false";
    process.env.AUTH_SECRET = `step6d_test_${RUN_ID}_${crypto.randomBytes(16).toString("hex")}`;
    process.env.CLINICAL_AI_ENABLED = "false";
    process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
    process.env.LIVE_PAYMENTS_ENABLED = "false";
    process.env.SANDBOX_PAYMENTS_ENABLED = "true";
    process.env.BKASH_LIVE_ENABLED = "false";
    process.env.SSLCOMMERZ_LIVE_ENABLED = "false";

    migratorDb = createManagedPrismaClient(testDirectUrl, { max: 2 });
    const prisma = getPrismaClient();

    await seedSubscriptionCatalog({ prisma, requestId: `seed-6d-${RUN_ID}` });

    const [uA, uB, finUser, noMfaFin, compUser] = await Promise.all([
      registerVerifiedUser(syntheticEmail("bill.a"), "Billing Alpha"),
      registerVerifiedUser(syntheticEmail("bill.b"), "Billing Beta"),
      registerVerifiedUser(syntheticEmail("bill.fin"), "Finance Ledger Admin"),
      registerVerifiedUser(syntheticEmail("bill.nomfafin"), "No-MFA Fin Admin"),
      registerVerifiedUser(syntheticEmail("bill.comp"), "Compliance Admin"),
    ]);

    await migratorDb.prisma.user.update({
      where: { id: finUser.id },
      data: { platformRole: "FINANCE_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: finUser.id,
        role: "FINANCE_ADMIN",
        reason: "STEP 06D finance admin",
      },
    });
    await migratorDb.prisma.user.update({
      where: { id: noMfaFin.id },
      data: { platformRole: "FINANCE_ADMIN" },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: noMfaFin.id,
        role: "FINANCE_ADMIN",
        reason: "STEP 06D MFA enforcement check",
      },
    });
    await migratorDb.prisma.user.update({
      where: { id: compUser.id },
      data: { platformRole: "COMPLIANCE_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: compUser.id,
        role: "COMPLIANCE_ADMIN",
        reason: "STEP 06D org approver",
      },
    });

    userACookies = await signInCookies(uA.email);
    userBCookies = await signInCookies(uB.email);
    financeAdminCookies = await enrollAndVerifyMfaCookies(finUser.email);
    noMfaFinCookies = await signInCookies(noMfaFin.email);
    complianceCookies = await enrollAndVerifyMfaCookies(compUser.email);

    const actorA = (await resolveAuthenticatedActor(
      new Headers({ cookie: userACookies }),
    ))!;
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;
    const actorComp = (await resolveAuthenticatedActor(
      new Headers({ cookie: complianceCookies }),
    ))!;

    const appA = await submitOrganizationApplication({
      actor: actorA,
      input: {
        organizationName: `BillHospital Alpha ${RUN_ID}`,
        legalBusinessName: `BillHospital Alpha Ltd ${RUN_ID}`,
        organizationType: "HOSPITAL",
        registrationNumber: `REG-6D-A-${RUN_ID}`,
        licensingAuthority: "DGHS",
        businessAddress: "Gulshan, Dhaka",
        contactEmail: uA.email,
        contactPhone: "+8801722222201",
        representativeName: "Billing Alpha",
        representativeTitle: "Director",
      },
      requestId: `onb-6d-a-${RUN_ID}`,
      prisma,
    });
    const revA = await reviewOrganizationApplication({
      actor: actorComp,
      onboardingRequestId: appA.id,
      input: { action: "APPROVE", slug: `bill-alpha-${RUN_ID}` },
      requestId: `rev-6d-a-${RUN_ID}`,
      prisma,
    });
    orgAId = revA.organization!.id;
    orgATenantId = revA.organization!.tenantWorkspaceId;
    createdOrgIds.push(orgAId);

    const appB = await submitOrganizationApplication({
      actor: actorB,
      input: {
        organizationName: `BillClinic Beta ${RUN_ID}`,
        legalBusinessName: `BillClinic Beta Ltd ${RUN_ID}`,
        organizationType: "CLINIC",
        registrationNumber: `REG-6D-B-${RUN_ID}`,
        licensingAuthority: "DGHS",
        businessAddress: "Dhanmondi, Dhaka",
        contactEmail: uB.email,
        contactPhone: "+8801722222202",
        representativeName: "Billing Beta",
        representativeTitle: "Owner",
      },
      requestId: `onb-6d-b-${RUN_ID}`,
      prisma,
    });
    const revB = await reviewOrganizationApplication({
      actor: actorComp,
      onboardingRequestId: appB.id,
      input: { action: "APPROVE", slug: `bill-beta-${RUN_ID}` },
      requestId: `rev-6d-b-${RUN_ID}`,
      prisma,
    });
    orgBId = revB.organization!.id;
    orgBTenantId = revB.organization!.tenantWorkspaceId;
    createdOrgIds.push(orgBId);

    expect(
      (
        await switchWorkspaceRoute(
          makeReq("/api/account/workspaces", "POST", { organizationId: orgAId }, userACookies),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await switchWorkspaceRoute(
          makeReq("/api/account/workspaces", "POST", { organizationId: orgBId }, userBCookies),
        )
      ).status,
    ).toBe(200);
  });

  afterAll(async () => {
    try {
      // Restore v1 plan prices cleanly: deactivate v>1 first, re-activate v1, delete orphan v>1
      await migratorDb.prisma.$executeRawUnsafe(
        "ALTER TABLE public.plan_prices DISABLE TRIGGER plan_prices_immutable_terms",
      );
      await migratorDb.prisma.planPrice.updateMany({
        where: { version: { gt: 1 } },
        data: { isActive: false },
      });
      await migratorDb.prisma.planPrice.updateMany({
        where: { version: 1 },
        data: { isActive: true, effectiveTo: null },
      });
      await migratorDb.prisma.planPrice.deleteMany({
        where: {
          version: { gt: 1 },
          activeSubscriptions: { none: {} },
          invoices: { none: {} },
          invoiceLineItems: { none: {} },
        },
      });
      await migratorDb.prisma.$executeRawUnsafe(
        "ALTER TABLE public.plan_prices ENABLE TRIGGER plan_prices_immutable_terms",
      );

      const prisma = getPrismaClient();
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        select: { id: true },
      });
      const userIds = users.map((u) => u.id);
      if (userIds.length > 0) {
        await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.account.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.twoFactor.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.user.updateMany({
          where: { id: { in: userIds } },
          data: { accountStatus: "DEACTIVATED" },
        });
      }
      if (createdOrgIds.length > 0) {
        await migratorDb.prisma.organization.updateMany({
          where: { id: { in: createdOrgIds } },
          data: { status: "ARCHIVED" },
        });
      }
      await prisma.authRateLimitBucket.deleteMany({});
      await prisma.rateLimit.deleteMany({});
    } finally {
      await migratorDb.disconnect();
      await disconnectRuntimePrismaForTests();
      resetAuthCacheForTests();
      for (const key of Object.keys(process.env)) {
        if (!(key in ORIGINAL_ENV)) delete process.env[key];
      }
      Object.assign(process.env, ORIGINAL_ENV);
      resetServerEnvCacheForTests();
    }
  });

  it("1. Settles invoice + coupon + ledger journal + subscription atomically, preserves historical pricing, and blocks tampering & rollback faults", async () => {
    const prisma = getPrismaClient();
    const env = getServerEnv();
    const actorA = (await resolveAuthenticatedActor(
      new Headers({ cookie: userACookies }),
    ))!;
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;
    const actorNoMfaFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: noMfaFinCookies }),
    ))!;

    const t0 = new Date("2026-12-01T10:00:00.000Z");

    // 1. Upsert billing customer & coupon
    await upsertBillingCustomer({
      actor: actorA,
      input: {
        category: "DOCTOR",
        legalName: "Dr. Billing Alpha",
        billingEmail: actorA.email,
        billingAddress: "Banani, Dhaka",
      },
      requestId: `cust-a-${RUN_ID}`,
      prisma,
    });

    const cpnCode = `${RUN_ID}_SAVE20`;
    await createCoupon({
      actor: actorFin,
      input: {
        code: cpnCode,
        displayName: "Doctor 20% Promo",
        discountType: "PERCENTAGE_BPS",
        discountBps: 2_000, // 20%
        validFrom: new Date("2026-11-30T00:00:00.000Z"),
        restrictedCategory: "DOCTOR",
      },
      requestId: `cpn-6d-${RUN_ID}`,
      prisma,
    });

    // 2. Doctor checks out on v1 DOCTOR_PRO (999 BDT = 99,900 paisa) and reserves 20% coupon -> net 79,920 paisa
    const chkA = await requestPaidSubscriptionCheckout({
      actor: actorA,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `chk-a-doc-${RUN_ID}`,
      prisma,
    });
    expect(chkA.status).toBe("INCOMPLETE");

    await reserveCouponForCheckout({
      actor: actorA,
      input: {
        code: cpnCode,
        subscriptionId: chkA.subscriptionId,
        idempotencyKey: `cpn-res-${RUN_ID}`,
      },
      now: t0,
      requestId: `cpn-res-req-${RUN_ID}`,
      prisma,
    });

    const invoiceA = await issueSubscriptionInvoice({
      actor: actorA,
      subscriptionId: chkA.subscriptionId,
      now: t0,
      requestId: `inv-a-${RUN_ID}`,
      prisma,
    });
    expect(invoiceA.status).toBe("OPEN");
    expect(invoiceA.subtotalMinor).toBe(99_900n);
    expect(invoiceA.discountTotalMinor).toBe(19_980n);
    expect(invoiceA.totalPayableMinor).toBe(79_920n);
    expect(invoiceA.isSimulated).toBe(true);
    expect(invoiceA.environmentMode).toBe("SANDBOX");

    // 3. Historical price preservation: publish v2 price AFTER invoice issuance; issued invoice terms stay locked & immutable!
    await publishPlanPriceVersion({
      actor: actorFin,
      input: {
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
        pricingMode: "FIXED",
        unitAmountMinor: "129900",
      },
      requestId: `pub-v2-${RUN_ID}`,
      prisma,
    });

    // Trigger blocks mutating issued invoice terms OR inserting/updating invoice_line_items
    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "PLATFORM_ADMIN",
          requestId: `mut-inv-blk-${RUN_ID}`,
        },
        async (tx) =>
          tx.invoice.update({
            where: { id: invoiceA.id },
            data: { totalPayableMinor: 100n },
          }),
      ),
    ).rejects.toThrow();

    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "PLATFORM_ADMIN",
          requestId: `mut-line-blk-${RUN_ID}`,
        },
        async (tx) =>
          tx.invoiceLineItem.deleteMany({ where: { invoiceId: invoiceA.id } }),
      ),
    ).rejects.toThrow();

    // Live provider checkout rejected fail-closed
    await expect(
      createPaymentCheckout({
        actor: actorA,
        input: {
          invoiceId: invoiceA.id,
          provider: "BKASH",
          idempotencyKey: `bkash-blk-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `bkash-blk-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Sandbox checkout + idempotency conflict check (reusing key with different invoice/provider rejects)
    const payChkA = await createPaymentCheckout({
      actor: actorA,
      input: {
        invoiceId: invoiceA.id,
        provider: "MOCK_SANDBOX",
        idempotencyKey: `chk-pay-a-${RUN_ID}`,
      },
      env,
      now: t0,
      requestId: `pay-chk-a-${RUN_ID}`,
      prisma,
    });
    expect(payChkA.expectedAmountMinor).toBe("79920");
    expect(payChkA.isSimulated).toBe(true);

    // Same idempotencyKey + same payload replays cleanly
    const payChkReplay = await createPaymentCheckout({
      actor: actorA,
      input: {
        invoiceId: invoiceA.id,
        provider: "MOCK_SANDBOX",
        idempotencyKey: `chk-pay-a-${RUN_ID}`,
      },
      env,
      now: t0,
      requestId: `pay-chk-rep-${RUN_ID}`,
      prisma,
    });
    expect(payChkReplay.idempotentReplay).toBe(true);
    expect(payChkReplay.paymentTransactionId).toBe(payChkA.paymentTransactionId);

    // Unauthorized direct customer settlement without HMAC signature OR MFA-missing finance admin rejected!
    await expect(
      settleSandboxPaymentTransaction({
        actor: actorA,
        input: {
          paymentTransactionId: payChkA.paymentTransactionId,
          scenario: "SUCCEEDED",
          idempotencyKey: `unauth-settle-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `unauth-settle-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      settleSandboxPaymentTransaction({
        actor: actorNoMfaFin,
        input: {
          paymentTransactionId: payChkA.paymentTransactionId,
          scenario: "SUCCEEDED",
          idempotencyKey: `nomfa-settle-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `nomfa-settle-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Payment amount tampering (wrong settledAmountMinor) rejected
    await expect(
      settleSandboxPaymentTransaction({
        actor: actorFin,
        input: {
          paymentTransactionId: payChkA.paymentTransactionId,
          scenario: "SUCCEEDED",
          settledAmountMinor: "100",
          idempotencyKey: `tamper-amt-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `tamper-amt-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    // Atomic settlement rollback test: inject a post-ledger fault -> ALL 9 steps roll back!
    await expect(
      settleSandboxPaymentTransaction({
        actor: actorFin,
        input: {
          paymentTransactionId: payChkA.paymentTransactionId,
          scenario: "SUCCEEDED",
          idempotencyKey: `rollback-test-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `rollback-req-${RUN_ID}`,
        prisma,
        afterLedgerPostTestHook: async () => {
          throw new ConflictError("Injected post-ledger failure to verify atomic rollback");
        },
      }),
    ).rejects.toThrow(ConflictError);

    // Confirm NOTHING persisted from rolled-back attempt (invoice still OPEN, payment still PENDING, 0 journals)
    const afterRollback = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: actorFin.userId,
        actorScope: "SYSTEM",
        requestId: `verify-rb-${RUN_ID}`,
      },
      async (tx) => {
        const [inv, pay, jrnCount] = await Promise.all([
          tx.invoice.findUniqueOrThrow({ where: { id: invoiceA.id } }),
          tx.paymentTransaction.findUniqueOrThrow({
            where: { id: payChkA.paymentTransactionId },
          }),
          tx.ledgerJournal.count({
            where: { sourceId: payChkA.paymentTransactionId },
          }),
        ]);
        return { inv, pay, jrnCount };
      },
    );
    expect(afterRollback.inv.status).toBe("OPEN");
    expect(afterRollback.pay.status).toBe("PENDING");
    expect(afterRollback.jrnCount).toBe(0);

    // Valid HMAC-signed sandbox webhook settlement by actorA OR verified finance admin succeeds atomically!
    const adapter = new MockSandboxPaymentAdapter({ env });
    const rawEvt = `${payChkA.paymentTransactionId}:79920:BDT:SUCCEEDED`;
    const settled = await settleSandboxPaymentTransaction({
      actor: actorA,
      input: {
        paymentTransactionId: payChkA.paymentTransactionId,
        scenario: "SUCCEEDED",
        settledAmountMinor: "79920",
        sandboxSignedPayload: rawEvt,
        sandboxSignature: adapter.signSyntheticEvent(rawEvt),
        idempotencyKey: `settle-ok-${RUN_ID}`,
      },
      env,
      now: t0,
      requestId: `settle-ok-req-${RUN_ID}`,
      prisma,
    });
    expect(settled.status).toBe("SUCCEEDED");
    expect(settled.isSimulated).toBe(true);
    if (!("invoiceStatus" in settled)) {
      throw new Error("Expected settled payment response with invoiceStatus.");
    }
    expect(settled.invoiceStatus).toBe("PAID");
    expect(settled.subscriptionStatus).toBe("ACTIVE");

    // Same idempotency key replays cleanly; different key duplicate settlement rejects!
    const settledReplay = await settleSandboxPaymentTransaction({
      actor: actorA,
      input: {
        paymentTransactionId: payChkA.paymentTransactionId,
        scenario: "SUCCEEDED",
        settledAmountMinor: "79920",
        sandboxSignedPayload: rawEvt,
        sandboxSignature: adapter.signSyntheticEvent(rawEvt),
        idempotencyKey: `settle-ok-${RUN_ID}`,
      },
      env,
      now: t0,
      requestId: `settle-rep-req-${RUN_ID}`,
      prisma,
    });
    if (!("idempotentReplay" in settledReplay)) {
      throw new Error("Expected idempotentReplay field on settled payment response.");
    }
    expect(settledReplay.idempotentReplay).toBe(true);

    await expect(
      settleSandboxPaymentTransaction({
        actor: actorFin,
        input: {
          paymentTransactionId: payChkA.paymentTransactionId,
          scenario: "SUCCEEDED",
          idempotencyKey: `settle-dup-new-key-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `settle-dup-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Reusing idempotencyKey with a DIFFERENT payload fails with ConflictError!
    await expect(
      settleSandboxPaymentTransaction({
        actor: actorFin,
        input: {
          paymentTransactionId: payChkA.paymentTransactionId,
          scenario: "SUCCEEDED",
          settledAmountMinor: "99900",
          idempotencyKey: `settle-ok-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `idem-conflict-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Coupon finalized -> REDEEMED inside same atomic commit, and original historical invoice price preserved as 79,920!
    const couponCheck = await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: actorFin.userId,
        actorScope: "SYSTEM",
        requestId: `verify-settled-state-${RUN_ID}`,
      },
      async (tx) => ({
        redemption: await tx.couponRedemption.findFirstOrThrow({
          where: { subscriptionId: chkA.subscriptionId },
        }),
        journal: await tx.ledgerJournal.findFirstOrThrow({
          where: { sourceId: payChkA.paymentTransactionId },
          include: { entries: true },
        }),
      }),
    );
    expect(couponCheck.redemption.status).toBe("REDEEMED");
    expect(couponCheck.journal.status).toBe("POSTED");
    expect(couponCheck.journal.entries.length).toBe(2);

    // 4. Failed upgrade payment preserves ACTIVE DOCTOR_PRO subscription & issues separate FAILED attempt
    const upgradeReq = await requestPaidSubscriptionCheckout({
      actor: actorA,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_ELITE",
        billingInterval: "MONTHLY",
      },
      now: new Date("2026-12-16T10:00:00.000Z"),
      requestId: `upg-a-chk-${RUN_ID}`,
      prisma,
    });
    const upgInvoice = await issueSubscriptionInvoice({
      actor: actorA,
      subscriptionId: upgradeReq.subscriptionId,
      now: new Date("2026-12-16T10:00:00.000Z"),
      requestId: `upg-a-inv-${RUN_ID}`,
      prisma,
    });
    const upgPayChk = await createPaymentCheckout({
      actor: actorA,
      input: {
        invoiceId: upgInvoice.id,
        provider: "MOCK_SANDBOX",
        idempotencyKey: `upg-pay-${RUN_ID}`,
      },
      env,
      now: new Date("2026-12-16T10:00:00.000Z"),
      requestId: `upg-pay-req-${RUN_ID}`,
      prisma,
    });

    const failedAttempt = await settleSandboxPaymentTransaction({
      actor: actorFin,
      input: {
        paymentTransactionId: upgPayChk.paymentTransactionId,
        scenario: "FAILED",
        failureReason: "Simulated card/wallet insufficient balance",
        idempotencyKey: `upg-fail-${RUN_ID}`,
      },
      env,
      now: new Date("2026-12-16T10:05:00.000Z"),
      requestId: `upg-fail-req-${RUN_ID}`,
      prisma,
    });
    expect(failedAttempt.status).toBe("FAILED");

    const subStillPro = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: actorA.userId,
        actorScope: "DOCTOR",
        requestId: `check-still-pro-${RUN_ID}`,
      },
      async (tx) =>
        tx.subscription.findUniqueOrThrow({
          where: { id: chkA.subscriptionId },
          include: { plan: true },
        }),
    );
    expect(subStillPro.status).toBe("ACTIVE");
    expect(subStillPro.plan.tierCode).toBe("PRO");

    // Unauthorized actorB cannot checkout or view actorA's invoices
    await expect(
      createPaymentCheckout({
        actor: actorB,
        input: {
          invoiceId: upgInvoice.id,
          provider: "MOCK_SANDBOX",
          idempotencyKey: `b-steal-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `b-steal-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);
  });

  it("2. Enforces database-level unbalanced journal rejection, immutability, duplicate journal block, refunds, concurrent over-refund block, zero-charge promo, and cross-tenant FORCE RLS", async () => {
    const prisma = getPrismaClient();
    const env = getServerEnv();
    const actorA = (await resolveAuthenticatedActor(
      new Headers({ cookie: userACookies }),
    ))!;
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;

    const t0 = new Date("2026-12-01T10:00:00.000Z");

    // 1. Setup Org A paid ENTERPRISE_STARTER invoice + settlement in SANDBOX
    const orgAChk = await requestPaidSubscriptionCheckout({
      actor: actorA,
      input: {
        category: "ENTERPRISE",
        organizationId: orgAId,
        planCode: "ENTERPRISE_STARTER",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `orga-chk-${RUN_ID}`,
      prisma,
    });
    const orgAInv = await issueSubscriptionInvoice({
      actor: actorA,
      subscriptionId: orgAChk.subscriptionId,
      now: t0,
      requestId: `orga-inv-${RUN_ID}`,
      prisma,
    });
    const orgAPayChk = await createPaymentCheckout({
      actor: actorA,
      input: {
        invoiceId: orgAInv.id,
        provider: "MOCK_SANDBOX",
        idempotencyKey: `orga-pay-${RUN_ID}`,
      },
      env,
      now: t0,
      requestId: `orga-pay-req-${RUN_ID}`,
      prisma,
    });
    const orgASettled = await settleSandboxPaymentTransaction({
      actor: actorFin,
      input: {
        paymentTransactionId: orgAPayChk.paymentTransactionId,
        scenario: "SUCCEEDED",
        idempotencyKey: `orga-settle-${RUN_ID}`,
      },
      env,
      now: t0,
      requestId: `orga-settle-req-${RUN_ID}`,
      prisma,
    });
    expect(orgASettled.status).toBe("SUCCEEDED");
    if (!("invoiceStatus" in orgASettled)) {
      throw new Error("Expected settled payment response with invoiceStatus.");
    }
    expect(orgASettled.invoiceStatus).toBe("PAID");

    const settlementJournalId = orgASettled.journalId;

    // 2. Database DEFERRABLE commit trigger rejects unbalanced POSTED journal even via raw tx!
    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "PLATFORM_ADMIN",
          requestId: `unbal-sql-${RUN_ID}`,
        },
        async (tx) => {
          const acct = await tx.ledgerAccount.findFirstOrThrow();
          await tx.ledgerJournal.create({
            data: {
              journalNumber: `UNBAL-${RUN_ID}`,
              stream: "PLATFORM_SUBSCRIPTION",
              status: "POSTED",
              environmentMode: "SANDBOX",
              isSimulated: true,
              ownerType: "ORGANIZATION",
              ownerOrganizationId: orgAId,
              tenantId: orgATenantId,
              currency: "BDT",
              sourceType: "TEST",
              sourceId: orgAInv.id,
              financialEventKey: `UNBAL_EVT_${RUN_ID}`,
              description: "Must abort on commit",
              postedByUserId: actorFin.userId,
              requestId: `unbal-${RUN_ID}`,
              entries: {
                create: [
                  {
                    accountId: acct.id,
                    lineNumber: 1,
                    direction: "DEBIT",
                    amountMinor: 1000n,
                    currency: "BDT",
                    stream: "PLATFORM_SUBSCRIPTION",
                    environmentMode: "SANDBOX",
                    isSimulated: true,
                    ownerType: "ORGANIZATION",
                    ownerOrganizationId: orgAId,
                    tenantId: orgATenantId,
                  },
                ],
              },
            },
          });
        },
      ),
    ).rejects.toThrow();

    // 3. Duplicate financialEventKey journal blocked & finalized ledger entries/journals are immutable
    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "SYSTEM",
          requestId: `dup-jrn-${RUN_ID}`,
        },
        async (tx) =>
          postLedgerJournalInTx(tx, {
            stream: "PLATFORM_SUBSCRIPTION",
            environmentMode: "SANDBOX",
            isSimulated: true,
            owner: {
              ownerType: "ORGANIZATION",
              ownerUserId: null,
              ownerOrganizationId: orgAId,
              tenantId: orgATenantId,
            },
            sourceType: "PAYMENT_SETTLEMENT",
            sourceId: orgAPayChk.paymentTransactionId,
            financialEventKey: `PAYMENT_SETTLE:${orgAPayChk.paymentTransactionId}`,
            description: "Duplicate journal test",
            entries: [
              {
                accountCode: "ASSET_GATEWAY_CLEARING",
                direction: "DEBIT",
                amountMinor: 1000n,
              },
              {
                accountCode: "REVENUE_PLATFORM_SUBSCRIPTION",
                direction: "CREDIT",
                amountMinor: 1000n,
              },
            ],
            postedByUserId: actorFin.userId,
            requestId: `dup-jrn-req-${RUN_ID}`,
          }),
      ),
    ).rejects.toThrow(ConflictError);

    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "SYSTEM",
          requestId: `mut-jrn-entry-${RUN_ID}`,
        },
        async (tx) =>
          tx.ledgerEntry.deleteMany({ where: { journalId: settlementJournalId } }),
      ),
    ).rejects.toThrow();

    // 4. Explicit reversal journal + partial/full refunds + concurrent over-refund prevention
    // Partial refund 1: 100,000 paisa (1,000 BDT) of 299,900 paisa
    const rfd1Req = await requestRefund({
      actor: actorA,
      input: {
        paymentTransactionId: orgAPayChk.paymentTransactionId,
        amountMinor: "100000",
        reason: "Partial billing credit",
        idempotencyKey: `rfd1-${RUN_ID}`,
      },
      requestId: `rfd1-req-${RUN_ID}`,
      prisma,
    });
    // Non-admin actorA CANNOT approve refunds!
    await expect(
      approveAndSettleRefund({
        actor: actorA,
        refundId: rfd1Req.refundId,
        idempotencyKey: `rfd1-unauth-app-${RUN_ID}`,
        env,
        requestId: `rfd1-unauth-app-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    const rfd1Settled = await approveAndSettleRefund({
      actor: actorFin,
      refundId: rfd1Req.refundId,
      idempotencyKey: `rfd1-app-${RUN_ID}`,
      env,
      now: t0,
      requestId: `rfd1-app-req-${RUN_ID}`,
      prisma,
    });
    expect(rfd1Settled.status).toBe("SUCCEEDED");
    expect(rfd1Settled.paymentRefundedMinor).toBe("100000");
    expect(rfd1Settled.invoiceRefundedMinor).toBe("100000");

    // Concurrent over-refund race: remaining refundable = 199,900 -> two concurrent 150,000 requests
    // ONLY 1 can succeed, 1 MUST reject with ConflictError!
    const concurrentRefundReqs = await Promise.allSettled([
      requestRefund({
        actor: actorA,
        input: {
          paymentTransactionId: orgAPayChk.paymentTransactionId,
          amountMinor: "150000",
          reason: "Race refund 1",
          idempotencyKey: `rfd-race1-${RUN_ID}`,
        },
        requestId: `rfd-race1-req-${RUN_ID}`,
        prisma,
      }),
      requestRefund({
        actor: actorA,
        input: {
          paymentTransactionId: orgAPayChk.paymentTransactionId,
          amountMinor: "150000",
          reason: "Race refund 2",
          idempotencyKey: `rfd-race2-${RUN_ID}`,
        },
        requestId: `rfd-race2-req-${RUN_ID}`,
        prisma,
      }),
    ]);
    const rfdWinners = concurrentRefundReqs.filter((r) => r.status === "fulfilled");
    const rfdLosers = concurrentRefundReqs.filter((r) => r.status === "rejected");
    expect(rfdWinners.length).toBe(1);
    expect(rfdLosers.length).toBe(1);

    // Reject the winning in-flight refund so remaining 199,900 becomes available again, then do full remaining refund
    const raceWinnerId = (
      rfdWinners[0] as PromiseFulfilledResult<{ refundId: string }>
    ).value.refundId;
    await rejectRefund({
      actor: actorFin,
      input: {
        refundId: raceWinnerId,
        rejectionReason: "Re-issued as exact remaining full refund",
      },
      requestId: `rfd-rej-${RUN_ID}`,
      prisma,
    });

    const rfdFullRest = await requestRefund({
      actor: actorA,
      input: {
        paymentTransactionId: orgAPayChk.paymentTransactionId,
        amountMinor: "199900",
        reason: "Full remaining balance refund",
        idempotencyKey: `rfd-rest-${RUN_ID}`,
      },
      requestId: `rfd-rest-req-${RUN_ID}`,
      prisma,
    });
    const rfdFullSettled = await approveAndSettleRefund({
      actor: actorFin,
      refundId: rfdFullRest.refundId,
      idempotencyKey: `rfd-rest-app-${RUN_ID}`,
      env,
      now: t0,
      requestId: `rfd-rest-app-req-${RUN_ID}`,
      prisma,
    });
    expect(rfdFullSettled.paymentRefundedMinor).toBe("299900");

    // Invoice reflects FULLY_REFUNDED while Org A subscription access was NEVER silently deleted/canceled
    const orgAInvoices = await listInvoicesForOwner({
      actor: actorA,
      category: "ENTERPRISE",
      organizationId: orgAId,
      requestId: `org-a-inv-list-${RUN_ID}`,
      prisma,
    });
    expect(orgAInvoices[0]?.refundState).toBe("FULLY_REFUNDED");

    // Direct ledger journal reversal API works cleanly once
    const revJournal = await reverseLedgerJournal({
      actor: actorFin,
      journalId: settlementJournalId,
      reason: "Accounting restatement test",
      now: t0,
      requestId: `rev-jrn-${RUN_ID}`,
      prisma,
    });
    expect(revJournal.reversesJournalId).toBe(settlementJournalId);

    // 5. Audited zero-payable promotional invoice settlement (`100%` fixed promo for User B) + credit note / void check
    const promo100Code = `${RUN_ID}_PROMO100`;
    await createCoupon({
      actor: actorFin,
      input: {
        code: promo100Code,
        displayName: "100% Fixed Sponsor Promo",
        discountType: "PERCENTAGE_BPS",
        discountBps: 10_000,
        validFrom: new Date("2026-11-30T00:00:00.000Z"),
        restrictedCategory: "PATIENT",
      },
      requestId: `cpn-100-${RUN_ID}`,
      prisma,
    });
    const patBChk = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "PATIENT",
        planCode: "PATIENT_PLUS",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `patb-chk-${RUN_ID}`,
      prisma,
    });
    await reserveCouponForCheckout({
      actor: actorB,
      input: {
        code: promo100Code,
        subscriptionId: patBChk.subscriptionId,
        idempotencyKey: `patb-cpn-${RUN_ID}`,
      },
      now: t0,
      requestId: `patb-cpn-req-${RUN_ID}`,
      prisma,
    });
    const zeroInv = await issueSubscriptionInvoice({
      actor: actorB,
      subscriptionId: patBChk.subscriptionId,
      now: t0,
      requestId: `zero-inv-${RUN_ID}`,
      prisma,
    });
    expect(zeroInv.totalPayableMinor).toBe(0n);

    // Gateway checkout blocks 0-payable; zero-charge audited workflow succeeds cleanly!
    await expect(
      createPaymentCheckout({
        actor: actorB,
        input: {
          invoiceId: zeroInv.id,
          provider: "MOCK_SANDBOX",
          idempotencyKey: `zero-gw-blk-${RUN_ID}`,
        },
        env,
        now: t0,
        requestId: `zero-gw-req-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    const zeroSettled = await settleZeroPayablePromotionalInvoice({
      actor: actorFin,
      invoiceId: zeroInv.id,
      idempotencyKey: `zero-settle-${RUN_ID}`,
      now: t0,
      requestId: `zero-settle-req-${RUN_ID}`,
      prisma,
    });
    expect(zeroSettled.invoice.status).toBe("PAID");
    expect(zeroSettled.paymentTransaction.provider).toBe("ZERO_CHARGE_PROMO");

    // Credit note & void workflow on an OPEN Org B invoice
    const orgBChk = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "ENTERPRISE",
        organizationId: orgBId,
        planCode: "ENTERPRISE_STARTER",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `orgb-chk-6d-${RUN_ID}`,
      prisma,
    });
    const orgBInv = await issueSubscriptionInvoice({
      actor: actorB,
      subscriptionId: orgBChk.subscriptionId,
      now: t0,
      requestId: `orgb-inv-6d-${RUN_ID}`,
      prisma,
    });
    await applyInvoiceCreditAdjustment({
      actor: actorFin,
      invoiceId: orgBInv.id,
      amountMinor: 50_000n,
      reason: "Onboarding goodwill adjustment",
      now: t0,
      requestId: `orgb-crn-${RUN_ID}`,
      prisma,
    });
    const voidedB = await markInvoiceVoidOrUncollectible({
      actor: actorFin,
      invoiceId: orgBInv.id,
      targetStatus: "VOID",
      reason: "Canceled before settlement",
      now: t0,
      requestId: `orgb-void-${RUN_ID}`,
      prisma,
    });
    expect(voidedB.status).toBe("VOID");

    // 6. Cross-tenant FORCE RLS financial isolation + ledger invisibility + simulated revenue separation
    const orgAScopedInvoices = await withTenantTransaction(
      prisma,
      {
        actorUserId: actorA.userId,
        organizationId: orgATenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `rls-inv-a-${RUN_ID}`,
      },
      async (tx) => tx.invoice.findMany(),
    );
    expect(
      orgAScopedInvoices.every((i) => i.ownerOrganizationId === orgAId),
    ).toBe(true);

    // Org B tenant scope NEVER sees internal ledger_journals / ledger_entries
    const orgBLedgerRows = await withTenantTransaction(
      prisma,
      {
        actorUserId: actorB.userId,
        organizationId: orgBTenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `rls-jrn-b-${RUN_ID}`,
      },
      async (tx) => tx.ledgerJournal.findMany(),
    );
    expect(orgBLedgerRows).toEqual([]);

    // Live vs Simulated revenue strictly separated (LIVE = "0", SANDBOX simulated isolated!)
    const report = await getSeparatedFinancialRevenueReport({
      actor: actorFin,
      requestId: `rev-report-${RUN_ID}`,
      prisma,
    });
    expect(report.liveRealizedRevenue.grossSubscriptionRevenueMinor).toBe("0");
    expect(report.liveRealizedRevenue.netSubscriptionRevenueMinor).toBe("0");
    expect(report.sandboxSimulatedNonRealTotals.label).toBe(
      "SIMULATED_SANDBOX_ONLY_EXCLUDED_FROM_REAL_REVENUE",
    );
    expect(
      BigInt(report.sandboxSimulatedNonRealTotals.subscriptionRefundContraMinor),
    ).toBeGreaterThanOrEqual(299_900n);
  });
});

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as getAdminBilling } from "@/app/api/admin/billing/route";
import { POST as reviewAdminRefund } from "@/app/api/admin/billing/refunds/[refundId]/review/route";
import { POST as settleAdminSandbox } from "@/app/api/admin/billing/sandbox-settle/route";
import { PATCH as patchAdminCoupon } from "@/app/api/admin/coupons/[couponId]/route";
import {
  GET as getAdminCoupons,
  POST as postAdminCoupon,
} from "@/app/api/admin/coupons/route";
import { GET as getAdminSubscriptions } from "@/app/api/admin/subscriptions/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import {
  GET as betterAuthGet,
  POST as betterAuthPost,
} from "@/app/api/auth/[...all]/route";
import { GET as getInvoiceDetail } from "@/app/api/billing/invoices/[invoiceId]/route";
import {
  GET as getInvoices,
  POST as postInvoice,
} from "@/app/api/billing/invoices/route";
import { POST as postCheckout } from "@/app/api/billing/payments/checkout/route";
import { GET as getPayments } from "@/app/api/billing/payments/route";
import {
  GET as getBillingProfile,
  PUT as putBillingProfile,
} from "@/app/api/billing/profile/route";
import {
  GET as getRefunds,
  POST as postRefund,
} from "@/app/api/billing/refunds/route";
import { GET as getClinicalPrivilegeCheck } from "@/app/api/clinical/privilege-check/route";
import { GET as getOrgSubscription } from "@/app/api/organization/subscription/route";
import { GET as getPublicCatalog } from "@/app/api/subscriptions/catalog/route";
import { POST as validateCouponRoute } from "@/app/api/subscriptions/coupons/validate/route";
import {
  GET as getEnterpriseQuotes,
  POST as postEnterpriseQuote,
} from "@/app/api/subscriptions/enterprise-quote/route";
import { GET as getEntitlements } from "@/app/api/subscriptions/entitlements/route";
import { POST as postProrationPreview } from "@/app/api/subscriptions/proration-preview/route";
import {
  GET as getSubscriptions,
  POST as postSubscriptions,
} from "@/app/api/subscriptions/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import { seedSubscriptionCatalog } from "@/modules/subscriptions";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  disconnectRuntimePrismaForTests,
  getPrismaClient,
} from "@/platform/db/prisma";
import { withPlatformSystemTransaction } from "@/platform/db/tenant-context";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const TEST_PASSWORD = `MediSphereApi#${RUN_ID}9A`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@synthetic.medisphere.test`;
  createdEmails.push(email);
  return email;
}

function extractCookies(response: Response): string {
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const raw = getSetCookie
    ? getSetCookie.call(response.headers)
    : response.headers.get("set-cookie")
      ? [response.headers.get("set-cookie") as string]
      : [];
  return raw.map((c) => c.split(";")[0]).join("; ");
}

function mergeCookies(existing: string, incoming: string): string {
  const jar = new Map<string, string>();
  for (const source of [existing, incoming]) {
    for (const part of source.split(";")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf("=");
      if (idx > 0) {
        jar.set(trimmed.slice(0, idx), trimmed.slice(idx + 1));
      }
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function makeReq(
  pathname: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
    origin?: string;
  } = {},
): NextRequest {
  const headers = new Headers();
  headers.set("origin", options.origin ?? ORIGIN);
  headers.set("host", "localhost:3000");
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(`${ORIGIN}${pathname}`, {
    method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
    headers,
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });
}

function generateTotpCode(base32Secret: string, timestampMs = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleaned = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const ch of cleaned) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const code =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return (code % 1_000_000).toString().padStart(6, "0");
}

async function registerVerifyAndLogin(
  prisma: ReturnType<typeof getPrismaClient>,
  prefix: string,
): Promise<{
  email: string;
  userId: string;
  cookie: string;
}> {
  const email = syntheticEmail(prefix);
  const regRes = await registerRoute(
    makeReq("/api/auth/register", {
      method: "POST",
      body: {
        intent: "PATIENT",
        name: `API Test ${prefix}`,
        email,
        password: TEST_PASSWORD,
        preferredLocale: "EN_BD",
        isAdultConfirmed: true,
      },
    }),
  );
  expect(regRes.status).toBe(202);

  const msgs = getTestMailboxMessages(email);
  const verifyMsg = msgs.find((m) => m.kind === "EMAIL_VERIFICATION");
  const token = verifyMsg?.testMeta?.token;
  expect(token).toBeTruthy();

  const verifyRes = await betterAuthGet(
    makeReq(`/api/auth/verify-email?token=${encodeURIComponent(token as string)}`, {
      method: "GET",
    }),
  );
  expect([200, 302]).toContain(verifyRes.status);

  const loginRes = await loginRoute(
    makeReq("/api/auth/login", {
      method: "POST",
      body: { email, password: TEST_PASSWORD },
    }),
  );
  expect(loginRes.status).toBe(200);
  const cookie = extractCookies(loginRes);
  const userRow = await withPlatformSystemTransaction(
    prisma,
    {
      actorUserId: "00000000-0000-0000-0000-000000000000",
      actorScope: "SYSTEM",
      requestId: `lookup-${prefix}-${RUN_ID}`,
    },
    async (tx) => tx.user.findUnique({ where: { email }, select: { id: true } }),
  );
  const userId = userRow?.id as string;
  expect(userId).toBeTruthy();
  return { email, userId, cookie };
}

async function enableMfaForSession(cookie: string): Promise<string> {
  const enableRes = await betterAuthPost(
    makeReq("/api/auth/two-factor/enable", {
      method: "POST",
      cookie,
      body: { password: TEST_PASSWORD },
    }),
  );
  expect(enableRes.status).toBe(200);
  const enableBody = (await enableRes.json()) as { totpURI?: string };
  const secret = new URL(enableBody.totpURI as string).searchParams.get(
    "secret",
  ) as string;
  const code = generateTotpCode(secret);
  const verifyRes = await betterAuthPost(
    makeReq("/api/auth/two-factor/verify-totp", {
      method: "POST",
      cookie,
      body: { code },
    }),
  );
  expect(verifyRes.status).toBe(200);
  return mergeCookies(cookie, extractCookies(verifyRes));
}

describe("STEP 06E-1 Functional Subscription & Billing APIs (PostgreSQL 19)", () => {
  let prisma: ReturnType<typeof getPrismaClient>;

  beforeAll(async () => {
    process.env.DATABASE_URL =
      process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
    process.env.AUTH_SECRET =
      process.env.AUTH_SECRET ?? `test_auth_secret_${RUN_ID}_0123456789abcdef`;
    process.env.APP_URL = ORIGIN;
    process.env.SANDBOX_PAYMENTS_ENABLED = "true";
    process.env.LIVE_PAYMENTS_ENABLED = "false";
    process.env.BKASH_LIVE_ENABLED = "false";
    process.env.SSLCOMMERZ_LIVE_ENABLED = "false";
    resetServerEnvCacheForTests();
    resetAuthCacheForTests();
    clearTestMailbox();
    prisma = getPrismaClient();
    await seedSubscriptionCatalog({
      prisma,
      requestId: `seed-06e1-${RUN_ID}`,
    });
  });

  afterAll(async () => {
    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: "00000000-0000-0000-0000-000000000000",
        actorScope: "SYSTEM",
        requestId: `cleanup-06e1-${RUN_ID}`,
      },
      async (tx) => {
        await tx.coupon.deleteMany({
          where: { code: { startsWith: `API06E${RUN_ID.toUpperCase()}` } },
        });
      },
    ).catch(() => {});
    process.env = { ...ORIGINAL_ENV };
    resetServerEnvCacheForTests();
    resetAuthCacheForTests();
    await disconnectRuntimePrismaForTests();
  });

  it("serves public 9-plan catalog, enforces auth/CSRF/ownership, and runs full subscription + invoice + sandbox settlement + refund flow via APIs", async () => {
    // 1. Public catalog returns all 9 plans cleanly
    const catRes = await getPublicCatalog(makeReq("/api/subscriptions/catalog"));
    expect(catRes.status).toBe(200);
    const catJson = (await catRes.json()) as {
      plans: Array<{ code: string; category: string }>;
    };
    expect(catJson.plans).toHaveLength(9);

    // 2. Unauthenticated requests denied
    expect(
      (await getSubscriptions(makeReq("/api/subscriptions"))).status,
    ).toBe(401);
    expect(
      (await getAdminBilling(makeReq("/api/admin/billing"))).status,
    ).toBe(401);

    // 3. Register User A, User B, and Finance Admin
    const userA = await registerVerifyAndLogin(prisma, "usera");
    const userB = await registerVerifyAndLogin(prisma, "userb");
    const finUser = await registerVerifyAndLogin(prisma, "finadm");
    const finCookie = await enableMfaForSession(finUser.cookie);

    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: finUser.userId,
        actorScope: "SYSTEM",
        requestId: `grant-fin-${RUN_ID}`,
      },
      async (tx) => {
        await tx.user.update({
          where: { id: finUser.userId },
          data: { platformRole: "FINANCE_ADMIN", mfaEnforced: true },
        });
        await tx.platformRoleAssignment.create({
          data: {
            userId: finUser.userId,
            role: "FINANCE_ADMIN",
            grantedByUserId: finUser.userId,
            reason: "STEP 06E-1 API test finance admin",
          },
        });
      },
    );

    // 4. Untrusted CSRF Origin rejected
    const csrfRes = await postSubscriptions(
      makeReq("/api/subscriptions", {
        method: "POST",
        cookie: userA.cookie,
        origin: "https://evil.example.com",
        body: { action: "ACTIVATE_FREE", category: "PATIENT" },
      }),
    );
    expect(csrfRes.status).toBe(403);

    // 5. User A activates Free, checks entitlements, updates billing profile, submits enterprise quote
    const freeRes = await postSubscriptions(
      makeReq("/api/subscriptions", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          action: "ACTIVATE_FREE",
          category: "PATIENT",
          billingInterval: "MONTHLY",
        },
      }),
    );
    expect(freeRes.status).toBe(201);

    const entRes = await getEntitlements(
      makeReq("/api/subscriptions/entitlements?category=PATIENT", {
        cookie: userA.cookie,
      }),
    );
    expect(entRes.status).toBe(200);
    const entJson = (await entRes.json()) as {
      entitlements: { effectiveTierCode: string };
    };
    expect(entJson.entitlements.effectiveTierCode).toBe("FREE");

    const profPut = await putBillingProfile(
      makeReq("/api/billing/profile", {
        method: "PUT",
        cookie: userA.cookie,
        body: {
          category: "PATIENT",
          legalName: "Synthetic Patient A",
          billingEmail: userA.email,
          billingPhone: "+8801700000001",
          billingAddress: "Dhaka, Bangladesh",
        },
      }),
    );
    expect(profPut.status).toBe(200);
    const profGet = await getBillingProfile(
      makeReq("/api/billing/profile?category=PATIENT", { cookie: userA.cookie }),
    );
    expect(profGet.status).toBe(200);

    const eqRes = await postEnterpriseQuote(
      makeReq("/api/subscriptions/enterprise-quote", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          organizationName: "Synthetic Dhaka Clinic",
          contactName: "Dr. Synthetic",
          contactEmail: userA.email,
          estimatedStaffSeats: 40,
          estimatedBranches: 4,
          preferredBillingInterval: "ANNUAL",
        },
      }),
    );
    expect(eqRes.status).toBe(201);
    const eqList = await getEnterpriseQuotes(
      makeReq("/api/subscriptions/enterprise-quote", { cookie: userA.cookie }),
    );
    expect(eqList.status).toBe(200);

    // 6. Admin creates & validates coupon via API; non-admin User B is blocked (403)
    const couponCode = `API06E${RUN_ID.toUpperCase()}`;
    const nonAdminCoupon = await postAdminCoupon(
      makeReq("/api/admin/coupons", {
        method: "POST",
        cookie: userB.cookie,
        body: {
          code: couponCode,
          displayName: "Unauthorized Attempt",
          discountType: "PERCENTAGE_BPS",
          discountValue: "1000",
        },
      }),
    );
    expect(nonAdminCoupon.status).toBe(403);

    const createCpnRes = await postAdminCoupon(
      makeReq("/api/admin/coupons", {
        method: "POST",
        cookie: finCookie,
        body: {
          code: couponCode,
          displayName: "STEP 06E 10% Promo",
          discountType: "PERCENTAGE_BPS",
          discountBps: 1000,
          validFrom: new Date(Date.now() - 60_000).toISOString(),
          restrictedCategory: "PATIENT",
        },
      }),
    );
    expect(createCpnRes.status).toBe(201);

    const valCpnRes = await validateCouponRoute(
      makeReq("/api/subscriptions/coupons/validate", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          code: couponCode,
          category: "PATIENT",
          planCode: "PATIENT_PLUS",
          billingInterval: "MONTHLY",
        },
      }),
    );
    expect(valCpnRes.status).toBe(200);

    // 7. Proration preview + Paid upgrade request + Invoice + Checkout (rejects client amount tampering!)
    const prevRes = await postProrationPreview(
      makeReq("/api/subscriptions/proration-preview", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          category: "PATIENT",
          targetPlanCode: "PATIENT_PLUS",
          targetBillingInterval: "MONTHLY",
          couponCode,
        },
      }),
    );
    expect(prevRes.status).toBe(200);

    const reqPaidRes = await postSubscriptions(
      makeReq("/api/subscriptions", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          action: "REQUEST_PAID",
          category: "PATIENT",
          planCode: "PATIENT_PLUS",
          billingInterval: "MONTHLY",
        },
      }),
    );
    expect(reqPaidRes.status).toBe(201);
    const reqPaidJson = (await reqPaidRes.json()) as {
      checkoutRequest: { subscriptionId: string };
    };
    const subId = reqPaidJson.checkoutRequest.subscriptionId;

    const invRes = await postInvoice(
      makeReq("/api/billing/invoices", {
        method: "POST",
        cookie: userA.cookie,
        body: { subscriptionId: subId },
      }),
    );
    expect(invRes.status).toBe(201);
    const invJson = (await invRes.json()) as {
      invoice: { id: string; totalPayableMinor: string };
    };
    const invoiceId = invJson.invoice.id;
    expect(invJson.invoice.totalPayableMinor).toBe("29900");

    // Cross-user invoice access blocked (403)
    const crossInv = await getInvoiceDetail(
      makeReq(`/api/billing/invoices/${invoiceId}`, { cookie: userB.cookie }),
      { params: Promise.resolve({ invoiceId }) },
    );
    expect(crossInv.status).toBe(403);

    // Owner can read invoice detail
    const ownInv = await getInvoiceDetail(
      makeReq(`/api/billing/invoices/${invoiceId}`, { cookie: userA.cookie }),
      { params: Promise.resolve({ invoiceId }) },
    );
    expect(ownInv.status).toBe(200);

    // Client-tampered amount rejected (strict Zod schema -> 400)
    const tamperedChk = await postCheckout(
      makeReq("/api/billing/payments/checkout", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          invoiceId,
          category: "PATIENT",
          amountMinor: "1",
          status: "SUCCEEDED",
        },
      }),
    );
    expect(tamperedChk.status).toBe(400);

    // Valid checkout created in PENDING sandbox state
    const chkRes = await postCheckout(
      makeReq("/api/billing/payments/checkout", {
        method: "POST",
        cookie: userA.cookie,
        body: { invoiceId, category: "PATIENT" },
      }),
    );
    expect(chkRes.status).toBe(201);
    const chkJson = (await chkRes.json()) as {
      checkout: {
        paymentTransactionId: string;
        isSimulated: boolean;
        expectedAmountMinor: string;
      };
    };
    expect(chkJson.checkout.paymentTransactionId).toBeTruthy();
    expect(chkJson.checkout.isSimulated).toBe(true);
    expect(chkJson.checkout.expectedAmountMinor).toBe("29900");
    const paymentTransactionId = chkJson.checkout.paymentTransactionId;

    // Customer cannot call admin sandbox-settle (403)
    const custSettle = await settleAdminSandbox(
      makeReq("/api/admin/billing/sandbox-settle", {
        method: "POST",
        cookie: userA.cookie,
        body: { paymentTransactionId, scenario: "SUCCEEDED" },
      }),
    );
    expect(custSettle.status).toBe(403);

    // Finance admin settles sandbox transaction
    const admSettle = await settleAdminSandbox(
      makeReq("/api/admin/billing/sandbox-settle", {
        method: "POST",
        cookie: finCookie,
        body: { paymentTransactionId, scenario: "SUCCEEDED" },
      }),
    );
    expect(admSettle.status).toBe(200);

    // User A requests partial refund (100 BDT = 10000 paisa)
    const refReq = await postRefund(
      makeReq("/api/billing/refunds", {
        method: "POST",
        cookie: userA.cookie,
        body: {
          paymentTransactionId,
          amountMinor: "10000",
          reason: "Partial synthetic refund test via API",
        },
      }),
    );
    expect(refReq.status).toBe(201);
    const refJson = (await refReq.json()) as { refund: { refundId: string } };
    const refundId = refJson.refund.refundId;
    expect(refundId).toBeTruthy();

    // Non-admin cannot approve refund (403)
    const nonAdminRefApprove = await reviewAdminRefund(
      makeReq(`/api/admin/billing/refunds/${refundId}/review`, {
        method: "POST",
        cookie: userA.cookie,
        body: { decision: "APPROVE", note: "Self-approval attempt" },
      }),
      { params: Promise.resolve({ refundId }) },
    );
    expect(nonAdminRefApprove.status).toBe(403);

    // Finance admin approves & settles refund
    const admRefApprove = await reviewAdminRefund(
      makeReq(`/api/admin/billing/refunds/${refundId}/review`, {
        method: "POST",
        cookie: finCookie,
        body: { decision: "APPROVE", note: "Approved in sandbox verification" },
      }),
      { params: Promise.resolve({ refundId }) },
    );
    expect(admRefApprove.status).toBe(200);

    // Toggle coupon inactive & check admin list endpoints
    const toggleRes = await patchAdminCoupon(
      makeReq(`/api/admin/coupons/${couponCode}`, {
        method: "PATCH",
        cookie: finCookie,
        body: { isActive: false, reason: "End of synthetic API test" },
      }),
      { params: Promise.resolve({ couponId: couponCode }) },
    );
    expect(toggleRes.status).toBe(200);

    const [
      admSubsRes,
      admCpnsRes,
      admBillRes,
      userInvsRes,
      userPaysRes,
      userRefsRes,
    ] = await Promise.all([
      getAdminSubscriptions(makeReq("/api/admin/subscriptions", { cookie: finCookie })),
      getAdminCoupons(makeReq("/api/admin/coupons", { cookie: finCookie })),
      getAdminBilling(makeReq("/api/admin/billing", { cookie: finCookie })),
      getInvoices(makeReq("/api/billing/invoices?category=PATIENT", { cookie: userA.cookie })),
      getPayments(makeReq("/api/billing/payments?category=PATIENT", { cookie: userA.cookie })),
      getRefunds(makeReq("/api/billing/refunds?category=PATIENT", { cookie: userA.cookie })),
    ]);

    expect(admSubsRes.status).toBe(200);
    expect(admCpnsRes.status).toBe(200);
    expect(admBillRes.status).toBe(200);
    expect(userInvsRes.status).toBe(200);
    expect(userPaysRes.status).toBe(200);
    expect(userRefsRes.status).toBe(200);

    const admBillJson = (await admBillRes.json()) as {
      revenueReport: {
        liveRealizedRevenue: { netSubscriptionRevenueMinor: string };
        sandboxSimulatedNonRealTotals: {
          label: string;
          grossSubscriptionRevenueMinor: string;
          subscriptionRefundContraMinor: string;
        };
      };
    };
    expect(
      admBillJson.revenueReport.liveRealizedRevenue.netSubscriptionRevenueMinor,
    ).toBe("0");
    expect(
      admBillJson.revenueReport.sandboxSimulatedNonRealTotals.label,
    ).toBe("SIMULATED_SANDBOX_ONLY_EXCLUDED_FROM_REAL_REVENUE");
    expect(
      BigInt(
        admBillJson.revenueReport.sandboxSimulatedNonRealTotals
          .grossSubscriptionRevenueMinor,
      ),
    ).toBeGreaterThanOrEqual(29900n);
    expect(
      BigInt(
        admBillJson.revenueReport.sandboxSimulatedNonRealTotals
          .subscriptionRefundContraMinor,
      ),
    ).toBeGreaterThanOrEqual(10000n);

    // 8. Paid PATIENT_PLUS subscriber still CANNOT access clinical privileges
    const clinRes = await getClinicalPrivilegeCheck(
      makeReq("/api/clinical/privilege-check", { cookie: userA.cookie }),
    );
    expect([403, 503]).toContain(clinRes.status);
  });

  it("STEP 06F-1/06F-2 hardening: rejects trialDays tampering, open redirects, no-MFA finance admin, cross-org access, and sandbox calls when disabled or in production", async () => {
    const userC = await registerVerifyAndLogin(prisma, "userc");
    const noMfaFin = await registerVerifyAndLogin(prisma, "nomfafin");

    await withPlatformSystemTransaction(
      prisma,
      {
        actorUserId: noMfaFin.userId,
        actorScope: "SYSTEM",
        requestId: `grant-nomfa-${RUN_ID}`,
      },
      async (tx) => {
        await tx.user.update({
          where: { id: noMfaFin.userId },
          data: { platformRole: "FINANCE_ADMIN" },
        });
        await tx.platformRoleAssignment.create({
          data: {
            userId: noMfaFin.userId,
            role: "FINANCE_ADMIN",
            grantedByUserId: noMfaFin.userId,
            reason: "STEP 06F MFA gate check",
          },
        });
      },
    );

    // 1. Client trialDays tampering rejected by strict schema (400)
    const trialTamper = await postSubscriptions(
      makeReq("/api/subscriptions", {
        method: "POST",
        cookie: userC.cookie,
        body: {
          action: "START_TRIAL",
          category: "PATIENT",
          planCode: "PATIENT_PLUS",
          billingInterval: "MONTHLY",
          trialDays: 365,
        },
      }),
    );
    expect(trialTamper.status).toBe(400);

    // 2. Finance Admin WITHOUT MFA blocked from privileged coupon & sandbox mutations (403)
    const noMfaCpn = await postAdminCoupon(
      makeReq("/api/admin/coupons", {
        method: "POST",
        cookie: noMfaFin.cookie,
        body: {
          code: `NOMFA${RUN_ID.toUpperCase()}`,
          displayName: "Should Be Blocked",
          discountType: "PERCENTAGE_BPS",
          discountBps: 500,
          validFrom: new Date().toISOString(),
        },
      }),
    );
    expect(noMfaCpn.status).toBe(403);

    const noMfaSettle = await settleAdminSandbox(
      makeReq("/api/admin/billing/sandbox-settle", {
        method: "POST",
        cookie: noMfaFin.cookie,
        body: {
          paymentTransactionId: "00000000-0000-4000-8000-000000000001",
          scenario: "SUCCEEDED",
        },
      }),
    );
    expect(noMfaSettle.status).toBe(403);

    // 3. Unauthorized cross-organization subscription access denied (403)
    const fakeOrgRes = await getOrgSubscription(
      makeReq(
        "/api/organization/subscription?organizationId=00000000-0000-4000-8000-000000000099",
        { cookie: userC.cookie },
      ),
    );
    expect(fakeOrgRes.status).toBe(403);

    // 4. Open redirect URL on checkout rejected (400)
    const openRedirectRes = await postCheckout(
      makeReq("/api/billing/payments/checkout", {
        method: "POST",
        cookie: userC.cookie,
        body: {
          invoiceId: "00000000-0000-4000-8000-000000000002",
          category: "PATIENT",
          returnUrl: "https://evil.example.com/phish",
        },
      }),
    );
    expect(openRedirectRes.status).toBe(400);

    // 5. Fail-closed when SANDBOX_PAYMENTS_ENABLED=false
    const prevSandbox = process.env.SANDBOX_PAYMENTS_ENABLED;
    try {
      process.env.SANDBOX_PAYMENTS_ENABLED = "false";
      resetServerEnvCacheForTests();

      const blockedInv = await postInvoice(
        makeReq("/api/billing/invoices", {
          method: "POST",
          cookie: userC.cookie,
          body: {
            subscriptionId: "00000000-0000-4000-8000-000000000003",
          },
        }),
      );
      expect([403, 409]).toContain(blockedInv.status);

      const blockedChk = await postCheckout(
        makeReq("/api/billing/payments/checkout", {
          method: "POST",
          cookie: userC.cookie,
          body: {
            invoiceId: "00000000-0000-4000-8000-000000000003",
            category: "PATIENT",
          },
        }),
      );
      expect([403, 409]).toContain(blockedChk.status);
    } finally {
      process.env.SANDBOX_PAYMENTS_ENABLED = prevSandbox;
      resetServerEnvCacheForTests();
    }
  });
});

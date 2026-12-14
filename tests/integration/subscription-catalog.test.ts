import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as publishPlanPriceRoute } from "@/app/api/admin/plans/prices/route";
import {
  GET as betterAuthGet,
  POST as betterAuthPost,
} from "@/app/api/auth/[...all]/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { GET as publicCatalogRoute } from "@/app/api/subscriptions/catalog/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import {
  DEV_SUBSCRIPTION_CATALOG,
  getPublicSubscriptionCatalog,
  seedSubscriptionCatalog,
} from "@/modules/subscriptions";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  createManagedPrismaClient,
  disconnectRuntimePrismaForTests,
  getPrismaClient,
  type ManagedPrismaClient,
} from "@/platform/db/prisma";
import { withTenantTransaction } from "@/platform/db/tenant-context";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const TEST_PASS = `MediStep6A#${RUN_ID}K7`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@catalog.medisphere.test`;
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

async function enrollAndVerifyMfaSession(email: string) {
  await getPrismaClient().rateLimit.deleteMany({});
  const loginRes = await loginRoute(
    makeReq("/api/auth/login", "POST", { email, password: TEST_PASS }),
  );
  const cookies = extractCookies(loginRes);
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
  const challengeCookies = extractCookies(challenge);
  const verify = await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/verify-totp",
      "POST",
      { code: generateTotpCode(secret), trustDevice: false },
      challengeCookies,
    ),
  );
  return extractCookies(verify, challengeCookies);
}

describe("STEP 06A Subscription Catalog, Versioned Pricing & Category Isolation (PostgreSQL 19)", () => {
  let migratorDb: ManagedPrismaClient;
  let financeAdminCookies: string;
  let regularUserCookies: string;

  beforeAll(async () => {
    const testDbUrl = process.env.TEST_DATABASE_URL?.trim();
    const testDirectUrl = process.env.TEST_DIRECT_DATABASE_URL?.trim();
    if (!testDbUrl || !testDirectUrl) {
      throw new Error(
        "Missing TEST_DATABASE_URL / TEST_DIRECT_DATABASE_URL in .env.test.local.",
      );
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
    process.env.AUTH_SECRET = `step6a_test_${RUN_ID}_${crypto.randomBytes(16).toString("hex")}`;
    process.env.CLINICAL_AI_ENABLED = "false";
    process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
    process.env.LIVE_PAYMENTS_ENABLED = "false";

    resetServerEnvCacheForTests();
    resetAuthCacheForTests();
    clearTestMailbox();

    migratorDb = createManagedPrismaClient(testDirectUrl, { max: 2 });

    // Clean mutable test prices back to default v1 if prior runs bumped versions on test DB
    await migratorDb.prisma.$executeRawUnsafe(
      "ALTER TABLE public.plan_prices DISABLE TRIGGER plan_prices_immutable_terms",
    );
    await migratorDb.prisma.planPrice.deleteMany({
      where: { version: { gt: 1 } },
    });
    await migratorDb.prisma.planPrice.updateMany({
      where: { version: 1 },
      data: { isActive: true, effectiveTo: null },
    });
    await migratorDb.prisma.$executeRawUnsafe(
      "ALTER TABLE public.plan_prices ENABLE TRIGGER plan_prices_immutable_terms",
    );

    const financeEmail = syntheticEmail("finance.admin");
    const regularEmail = syntheticEmail("patient.viewer");
    const financeUser = await registerVerifiedUser(financeEmail, "Finance Admin");
    await registerVerifiedUser(regularEmail, "Regular User");

    await migratorDb.prisma.user.update({
      where: { id: financeUser.id },
      data: { platformRole: "FINANCE_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: financeUser.id,
        role: "FINANCE_ADMIN",
        reason: "STEP 06A synthetic finance pricing admin",
      },
    });

    financeAdminCookies = await enrollAndVerifyMfaSession(financeEmail);
    const regLogin = await loginRoute(
      makeReq("/api/auth/login", "POST", {
        email: regularEmail,
        password: TEST_PASS,
      }),
    );
    regularUserCookies = extractCookies(regLogin);
  });

  afterAll(async () => {
    try {
      // Restore test DB v1 clean state
      await migratorDb.prisma.$executeRawUnsafe(
        "ALTER TABLE public.plan_prices DISABLE TRIGGER plan_prices_immutable_terms",
      );
      await migratorDb.prisma.planPrice.deleteMany({
        where: { version: { gt: 1 } },
      });
      await migratorDb.prisma.planPrice.updateMany({
        where: { version: 1 },
        data: { isActive: true, effectiveTo: null },
      });
      await migratorDb.prisma.$executeRawUnsafe(
        "ALTER TABLE public.plan_prices ENABLE TRIGGER plan_prices_immutable_terms",
      );

      const prisma = getPrismaClient();
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length > 0) {
        await prisma.session.deleteMany({ where: { userId: { in: ids } } });
        await prisma.account.deleteMany({ where: { userId: { in: ids } } });
        await prisma.twoFactor.deleteMany({ where: { userId: { in: ids } } });
        await prisma.user.updateMany({
          where: { id: { in: ids } },
          data: { accountStatus: "DEACTIVATED" },
        });
      }
      await prisma.rateLimit.deleteMany({});
      await prisma.authRateLimitBucket.deleteMany({});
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

  it("seeds all 9 plans idempotently with proposed development BDT prices and enforces CUSTOM_QUOTE != 0", async () => {
    const prisma = getPrismaClient();

    // Seed twice back-to-back to verify deterministic idempotency
    const firstSeed = await seedSubscriptionCatalog({
      prisma,
      requestId: `seed-1-${RUN_ID}`,
    });
    const secondSeed = await seedSubscriptionCatalog({
      prisma,
      requestId: `seed-2-${RUN_ID}`,
    });

    expect(firstSeed.plansSeeded).toBe(9);
    expect(secondSeed.plansSeeded).toBe(9);
    expect(secondSeed.initialPricesCreated).toBe(0);

    const catalog = await getPublicSubscriptionCatalog({ prisma });
    expect(catalog.map((p) => p.code)).toEqual(
      DEV_SUBSCRIPTION_CATALOG.map((p) => p.code),
    );

    const priceByCode = new Map(catalog.map((p) => [p.code, p.prices]));

    // Verify exact STEP 06 proposed development minor-unit BDT pricing (MONTHLY first, ANNUAL = 10x MONTHLY)
    expect(priceByCode.get("PATIENT_FREE")?.map((p) => p.unitAmountMinor)).toEqual(["0", "0"]);
    expect(priceByCode.get("PATIENT_PLUS")?.map((p) => p.unitAmountMinor)).toEqual(["29900", "299000"]);
    expect(priceByCode.get("PATIENT_PREMIUM_FAMILY")?.map((p) => p.unitAmountMinor)).toEqual(["59900", "599000"]);

    expect(priceByCode.get("DOCTOR_FREE")?.map((p) => p.unitAmountMinor)).toEqual(["0", "0"]);
    expect(priceByCode.get("DOCTOR_PRO")?.map((p) => p.unitAmountMinor)).toEqual(["99900", "999000"]);
    expect(priceByCode.get("DOCTOR_ELITE")?.map((p) => p.unitAmountMinor)).toEqual(["199900", "1999000"]);

    expect(priceByCode.get("ENTERPRISE_STARTER")?.map((p) => p.unitAmountMinor)).toEqual(["299900", "2999000"]);
    expect(priceByCode.get("ENTERPRISE_BUSINESS")?.map((p) => p.unitAmountMinor)).toEqual(["799900", "7999000"]);

    // Enterprise Custom must be CUSTOM_QUOTE with NULL minor unit — NEVER treated as zero-cost 0
    const enterpriseCustom = priceByCode.get("ENTERPRISE_ENTERPRISE")!;
    expect(enterpriseCustom.every((p) => p.pricingMode === "CUSTOM_QUOTE")).toBe(true);
    expect(enterpriseCustom.every((p) => p.unitAmountMinor === null)).toBe(true);
    expect(enterpriseCustom.every((p) => p.formattedBdt === "Custom Quotation")).toBe(true);
  });

  it("enforces database constraints, RLS write protection, and historical price immutability", async () => {
    const prisma = getPrismaClient();

    // 1. Public catalog GET endpoint returns safe projection without auth secrets
    const res = await publicCatalogRoute(
      makeReq("/api/subscriptions/catalog?category=PATIENT", "GET"),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      currency: string;
      pricingStatus: string;
      plans: Array<{ code: string; prices: Array<Record<string, unknown>> }>;
    };
    expect(json.currency).toBe("BDT");
    expect(json.pricingStatus).toBe("DEVELOPMENT_PLACEHOLDERS_ONLY");
    expect(json.plans.map((p) => p.code)).toEqual([
      "PATIENT_FREE",
      "PATIENT_PLUS",
      "PATIENT_PREMIUM_FAMILY",
    ]);
    expect(json.plans[0]?.prices[0]?.createdByUserId).toBeUndefined();

    // 2. Runtime caller without PLATFORM_ADMIN/SYSTEM RLS scope CANNOT write to catalog tables
    await expect(
      withTenantTransaction(
        prisma,
        {
          actorUserId: SYSTEM_ID_OR_UUID(),
          organizationId: SYSTEM_ID_OR_UUID(),
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `forged-cat-write-${RUN_ID}`,
        },
        async (tx) =>
          tx.subscriptionPlan.update({
            where: { code: "PATIENT_PLUS" },
            data: { displayName: "Tampered Free" },
          }),
      ),
    ).rejects.toThrow();

    // 3. Database CHECK constraint rejects CUSTOM_QUOTE with amount 0 or mismatched category/tier
    const entPlan = await prisma.subscriptionPlan.findUniqueOrThrow({
      where: { code: "ENTERPRISE_ENTERPRISE" },
    });
    await expect(
      migratorDb.prisma.planPrice.create({
        data: {
          planId: entPlan.id,
          billingInterval: "MONTHLY",
          pricingMode: "CUSTOM_QUOTE",
          currency: "BDT",
          unitAmountMinor: 0n,
          version: 99,
          isActive: false,
        },
      }),
    ).rejects.toThrow();

    // 4. Historical PlanPrice financial terms are immutable (UPDATE amount & DELETE rejected by trigger)
    const activePlusPrice = await prisma.planPrice.findFirstOrThrow({
      where: {
        plan: { code: "PATIENT_PLUS" },
        billingInterval: "MONTHLY",
        isActive: true,
      },
    });
    await expect(
      migratorDb.prisma.$executeRaw`
        UPDATE public.plan_prices SET unit_amount_minor = 1 WHERE id = ${activePlusPrice.id}::uuid
      `,
    ).rejects.toThrow();
    await expect(
      migratorDb.prisma.$executeRaw`
        DELETE FROM public.plan_prices WHERE id = ${activePlusPrice.id}::uuid
      `,
    ).rejects.toThrow();

    // 5. Database CHECK rejects inserting clinical privilege keys into plan_entitlements
    await expect(
      migratorDb.prisma.planEntitlement.create({
        data: {
          planId: entPlan.id,
          featureKey: "DOCTOR_BMDC_VERIFICATION",
          valueType: "BOOLEAN",
          boolValue: true,
        },
      }),
    ).rejects.toThrow();
  });

  it("restricts price version publishing to MFA-verified finance/super admins and preserves price history", async () => {
    // Unauthorized non-admin denied 403
    const deniedUser = await publishPlanPriceRoute(
      makeReq(
        "/api/admin/plans/prices",
        "POST",
        {
          planCode: "DOCTOR_PRO",
          billingInterval: "MONTHLY",
          pricingMode: "FIXED",
          unitAmountMinor: "119900",
        },
        regularUserCookies,
      ),
    );
    expect(deniedUser.status).toBe(403);

    // Reject treating ENTERPRISE_ENTERPRISE custom quote as FREE 0n
    const rejectEnterpriseFree = await publishPlanPriceRoute(
      makeReq(
        "/api/admin/plans/prices",
        "POST",
        {
          planCode: "ENTERPRISE_ENTERPRISE",
          billingInterval: "MONTHLY",
          pricingMode: "FREE",
          unitAmountMinor: "0",
        },
        financeAdminCookies,
      ),
    );
    expect(rejectEnterpriseFree.status).toBe(400);

    // Authorized MFA finance admin publishes immutable v2 price cleanly
    const publishV2 = await publishPlanPriceRoute(
      makeReq(
        "/api/admin/plans/prices",
        "POST",
        {
          planCode: "DOCTOR_PRO",
          billingInterval: "MONTHLY",
          pricingMode: "FIXED",
          unitAmountMinor: "109900",
        },
        financeAdminCookies,
      ),
    );
    expect(publishV2.status).toBe(201);
    const v2Json = (await publishV2.json()) as {
      price: { version: number; unitAmountMinor: string; isActive: boolean };
    };
    expect(v2Json.price.version).toBe(2);
    expect(v2Json.price.unitAmountMinor).toBe("109900");
    expect(v2Json.price.isActive).toBe(true);

    // Public RLS query hides historical deactivated v1 price (sees only active v2)
    const publicVisiblePrices = await getPrismaClient().planPrice.findMany({
      where: { plan: { code: "DOCTOR_PRO" }, billingInterval: "MONTHLY" },
    });
    expect(publicVisiblePrices.length).toBe(1);
    expect(publicVisiblePrices[0]?.version).toBe(2);

    // Migrator / system scope sees BOTH immutable v1 history and active v2
    const doctorPro = await migratorDb.prisma.subscriptionPlan.findUniqueOrThrow({
      where: { code: "DOCTOR_PRO" },
      include: {
        prices: {
          where: { billingInterval: "MONTHLY" },
          orderBy: { version: "asc" },
        },
      },
    });
    expect(doctorPro.prices.length).toBe(2);
    expect(doctorPro.prices[0]?.version).toBe(1);
    expect(doctorPro.prices[0]?.isActive).toBe(false);
    expect(doctorPro.prices[0]?.unitAmountMinor).toBe(99_900n);
    expect(doctorPro.prices[1]?.version).toBe(2);
    expect(doctorPro.prices[1]?.isActive).toBe(true);
    expect(doctorPro.prices[1]?.unitAmountMinor).toBe(109_900n);
  });
});

function SYSTEM_ID_OR_UUID(): string {
  return crypto.randomUUID();
}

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
  acceptOrganizationInvitation,
  createOrganizationBranch,
  createOrganizationInvitation,
  reviewOrganizationApplication,
  submitOrganizationApplication,
  updateOrganizationMember,
} from "@/modules/organizations";
import {
  ALWAYS_ALLOWED_SAFETY_CAPABILITIES,
  NON_PURCHASABLE_PRIVILEGES,
  activateFreeSubscription,
  cancelSubscription,
  commitUsageReservation,
  confirmPaidSubscriptionActivation,
  consumeUsageQuota,
  createCoupon,
  evaluateFeatureFromSnapshot,
  expireSubscription,
  finalizeCouponRedemption,
  getUsageSummaryForOwner,
  grantEntitlementOverride,
  markSubscriptionPastDueAndGrace,
  releaseCouponReservation,
  releaseUsageReservation,
  requestPaidSubscriptionCheckout,
  reserveCouponForCheckout,
  reserveUsageQuota,
  resolveEffectiveEntitlements,
  revokeEntitlementOverride,
  seedSubscriptionCatalog,
  setCouponActiveState,
  startTrialSubscription,
  validateCouponForTarget,
} from "@/modules/subscriptions";
import { resolveAuthenticatedActor } from "@/platform/authz/server";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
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
const TEST_PASS = `MediStep6C#${RUN_ID}M8`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];
const createdOrgIds: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@entitlements.medisphere.test`;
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

describe("STEP 06C Persistent Entitlements, Usage Metering, Org Capacity, Coupons & FORCE RLS (PostgreSQL 19)", () => {
  let migratorDb: ManagedPrismaClient;
  let userACookies: string;
  let userBCookies: string;
  let userCCookies: string;
  let financeAdminCookies: string;
  let unverifiedMfaFinCookies: string;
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
    process.env.AUTH_SECRET = `step6c_test_${RUN_ID}_${crypto.randomBytes(16).toString("hex")}`;
    process.env.CLINICAL_AI_ENABLED = "false";
    process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
    process.env.LIVE_PAYMENTS_ENABLED = "false";

    migratorDb = createManagedPrismaClient(testDirectUrl, { max: 2 });
    const prisma = getPrismaClient();

    // Seed / sync 9 plans & STEP 06C reconciled quotas into PostgreSQL
    await seedSubscriptionCatalog({ prisma, requestId: `seed-6c-${RUN_ID}` });

    const [uA, uB, uC, finUser, noMfaFin, compUser] = await Promise.all([
      registerVerifiedUser(syntheticEmail("ent.a"), "Ent User Alpha"),
      registerVerifiedUser(syntheticEmail("ent.b"), "Ent User Beta"),
      registerVerifiedUser(syntheticEmail("ent.c"), "Ent User Gamma"),
      registerVerifiedUser(syntheticEmail("ent.fin"), "Finance Admin"),
      registerVerifiedUser(syntheticEmail("ent.nomfafin"), "No MFA Finance"),
      registerVerifiedUser(syntheticEmail("ent.comp"), "Compliance Officer"),
    ]);

    await migratorDb.prisma.user.update({
      where: { id: finUser.id },
      data: { platformRole: "FINANCE_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: finUser.id,
        role: "FINANCE_ADMIN",
        reason: "STEP 06C finance admin",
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
        reason: "STEP 06C no-MFA admin check",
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
        reason: "STEP 06C compliance reviewer",
      },
    });

    userACookies = await signInCookies(uA.email);
    userBCookies = await signInCookies(uB.email);
    userCCookies = await signInCookies(uC.email);
    financeAdminCookies = await enrollAndVerifyMfaCookies(finUser.email);
    unverifiedMfaFinCookies = await signInCookies(noMfaFin.email);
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
        organizationName: `CareClinic Alpha ${RUN_ID}`,
        legalBusinessName: `CareClinic Alpha Ltd ${RUN_ID}`,
        organizationType: "CLINIC",
        registrationNumber: `REG-6C-A-${RUN_ID}`,
        licensingAuthority: "DGHS",
        businessAddress: "Banani, Dhaka",
        contactEmail: uA.email,
        contactPhone: "+8801711111101",
        representativeName: "Ent Alpha",
        representativeTitle: "Owner",
      },
      requestId: `onb-6c-a-${RUN_ID}`,
      prisma,
    });
    const revA = await reviewOrganizationApplication({
      actor: actorComp,
      onboardingRequestId: appA.id,
      input: { action: "APPROVE", slug: `care-alpha-${RUN_ID}` },
      requestId: `rev-6c-a-${RUN_ID}`,
      prisma,
    });
    orgAId = revA.organization!.id;
    orgATenantId = revA.organization!.tenantWorkspaceId;
    createdOrgIds.push(orgAId);

    const appB = await submitOrganizationApplication({
      actor: actorB,
      input: {
        organizationName: `DiagLab Beta ${RUN_ID}`,
        legalBusinessName: `DiagLab Beta Ltd ${RUN_ID}`,
        organizationType: "DIAGNOSTIC_CENTER",
        registrationNumber: `REG-6C-B-${RUN_ID}`,
        licensingAuthority: "DGHS",
        businessAddress: "Uttara, Dhaka",
        contactEmail: uB.email,
        contactPhone: "+8801711111102",
        representativeName: "Ent Beta",
        representativeTitle: "Owner",
      },
      requestId: `onb-6c-b-${RUN_ID}`,
      prisma,
    });
    const revB = await reviewOrganizationApplication({
      actor: actorComp,
      onboardingRequestId: appB.id,
      input: { action: "APPROVE", slug: `diag-beta-${RUN_ID}` },
      requestId: `rev-6c-b-${RUN_ID}`,
      prisma,
    });
    orgBId = revB.organization!.id;
    orgBTenantId = revB.organization!.tenantWorkspaceId;
    createdOrgIds.push(orgBId);

    const swA = await switchWorkspaceRoute(
      makeReq("/api/account/workspaces", "POST", { organizationId: orgAId }, userACookies),
    );
    expect(swA.status).toBe(200);
    const swB = await switchWorkspaceRoute(
      makeReq("/api/account/workspaces", "POST", { organizationId: orgBId }, userBCookies),
    );
    expect(swB.status).toBe(200);
  });

  afterAll(async () => {
    try {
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

  it("1. Resolves DB entitlements across categories, free fallback, grace, expiration, overrides, safety floor & clinical separation", async () => {
    const prisma = getPrismaClient();
    const actorA = (await resolveAuthenticatedActor(
      new Headers({ cookie: userACookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;
    const actorNoMfa = (await resolveAuthenticatedActor(
      new Headers({ cookie: unverifiedMfaFinCookies }),
    ))!;

    // Default unsubscribed PATIENT -> free fallback (10 AI quota)
    const patDefault = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "PATIENT",
      requestId: `pat-def-${RUN_ID}`,
      prisma,
    });
    expect(patDefault.freeFallbackActive).toBe(true);
    expect(patDefault.effectiveTierCode).toBe("FREE");
    expect(
      evaluateFeatureFromSnapshot("AI_USAGE_QUOTA", patDefault).intLimit,
    ).toBe(10n);

    // Doctor Free vs Doctor Pro vs independent PATIENT subscription simultaneously
    await activateFreeSubscription({
      actor: actorA,
      input: { category: "DOCTOR", planCode: "DOCTOR_FREE" },
      requestId: `doc-free-${RUN_ID}`,
      prisma,
    });
    const docFree = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "DOCTOR",
      requestId: `doc-free-ent-${RUN_ID}`,
      prisma,
    });
    expect(evaluateFeatureFromSnapshot("AI_USAGE_QUOTA", docFree).intLimit).toBe(0n);

    // Patient PREMIUM_FAMILY trial works independently alongside Doctor FREE
    const patTrialNow = new Date("2026-12-01T00:00:00.000Z");
    await startTrialSubscription({
      actor: actorA,
      input: { category: "PATIENT", planCode: "PATIENT_PREMIUM_FAMILY" },
      now: patTrialNow,
      requestId: `pat-trial-${RUN_ID}`,
      prisma,
    });
    const patFamily = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "PATIENT",
      now: new Date("2026-12-05T00:00:00.000Z"),
      requestId: `pat-fam-ent-${RUN_ID}`,
      prisma,
    });
    expect(patFamily.effectiveTierCode).toBe("PREMIUM_FAMILY");
    expect(evaluateFeatureFromSnapshot("AI_USAGE_QUOTA", patFamily).intLimit).toBe(
      500n,
    );
    expect(
      evaluateFeatureFromSnapshot("PATIENT_FAMILY_WORKSPACE", patFamily).allowed,
    ).toBe(true);
    // Doctor category stays independent FREE!
    const docStillFree = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "DOCTOR",
      requestId: `doc-still-free-${RUN_ID}`,
      prisma,
    });
    expect(docStillFree.effectiveTierCode).toBe("FREE");

    // Clinical & trust privileges are NEVER granted even on paid family/doctor plans
    for (const priv of NON_PURCHASABLE_PRIVILEGES) {
      expect(evaluateFeatureFromSnapshot(priv, patFamily).allowed).toBe(false);
    }

    // Trial expiration -> inline lazy evaluation returns PATIENT to FREE fallback (10 AI)
    const patAfterTrial = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "PATIENT",
      now: new Date("2026-12-20T00:00:00.000Z"),
      requestId: `pat-exp-${RUN_ID}`,
      prisma,
    });
    expect(patAfterTrial.effectiveStatus).toBe("EXPIRED");
    expect(patAfterTrial.freeFallbackActive).toBe(true);
    expect(evaluateFeatureFromSnapshot("AI_USAGE_QUOTA", patAfterTrial).intLimit).toBe(
      10n,
    );
    expect(
      evaluateFeatureFromSnapshot("PATIENT_FAMILY_WORKSPACE", patAfterTrial).allowed,
    ).toBe(false);

    // Safety floor ALWAYS remains allowed even when expired
    for (const safety of ALWAYS_ALLOWED_SAFETY_CAPABILITIES) {
      expect(evaluateFeatureFromSnapshot(safety, patAfterTrial).allowed).toBe(true);
    }

    // Unauthorized entitlement overrides blocked: non-admin user & MFA-unverified finance admin & clinical key
    await expect(
      grantEntitlementOverride({
        actor: actorA,
        input: {
          ownerType: "ORGANIZATION",
          ownerOrganizationId: orgAId,
          category: "ENTERPRISE",
          featureKey: "ORG_BRANCH_LIMIT",
          valueType: "INTEGER",
          intLimit: 50,
          reason: "Self escalation attempt",
        },
        requestId: `ov-unauth-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      grantEntitlementOverride({
        actor: actorNoMfa,
        input: {
          ownerType: "ORGANIZATION",
          ownerOrganizationId: orgAId,
          category: "ENTERPRISE",
          featureKey: "ORG_BRANCH_LIMIT",
          valueType: "INTEGER",
          intLimit: 50,
          reason: "No MFA finance override",
        },
        requestId: `ov-nomfa-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      grantEntitlementOverride({
        actor: actorFin,
        input: {
          ownerType: "USER",
          ownerUserId: actorA.userId,
          category: "DOCTOR",
          featureKey: "DOCTOR_BMDC_VERIFICATION",
          valueType: "BOOLEAN",
          boolValue: true,
          reason: "Invalid clinical override",
        },
        requestId: `ov-clin-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Runtime RLS blocks customer/org direct insert into subscription_entitlement_overrides
    await expect(
      withTenantTransaction(
        prisma,
        {
          actorUserId: actorA.userId,
          organizationId: orgATenantId,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `ov-rls-block-${RUN_ID}`,
        },
        async (tx) =>
          tx.subscriptionEntitlementOverride.create({
            data: {
              ownerType: "ORGANIZATION",
              ownerOrganizationId: orgAId,
              tenantId: orgATenantId,
              category: "ENTERPRISE",
              featureKey: "ORG_BRANCH_LIMIT",
              valueType: "INTEGER",
              intLimit: 99n,
              reason: "Forged SQL override",
              grantedByUserId: actorA.userId,
            },
          }),
      ),
    ).rejects.toThrow();

    // Enterprise Custom plan (`ENTERPRISE_ENTERPRISE`) fails closed until explicit contract override configured
    const customTime = new Date("2026-12-01T00:00:00.000Z");
    const custCheckout = await requestPaidSubscriptionCheckout({
      actor: actorA,
      input: {
        category: "ENTERPRISE",
        organizationId: orgAId,
        planCode: "ENTERPRISE_ENTERPRISE",
        billingInterval: "ANNUAL",
        customAgreement: {
          agreementRef: `HOSP-ENT-${RUN_ID}`,
          agreedAmountMinor: "12000000",
        },
      },
      now: customTime,
      requestId: `ent-cust-chk-${RUN_ID}`,
      prisma,
    });
    await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: custCheckout.subscriptionId,
      paymentConfirmationRef: `FIN-ENT-${RUN_ID}`,
      now: customTime,
      requestId: `ent-cust-conf-${RUN_ID}`,
      prisma,
    });

    const entUnconfigured = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "ENTERPRISE",
      organizationId: orgAId,
      now: customTime,
      requestId: `ent-unconf-${RUN_ID}`,
      prisma,
    });
    const unconfBranches = evaluateFeatureFromSnapshot(
      "ORG_BRANCH_LIMIT",
      entUnconfigured,
    );
    expect(unconfBranches.requiresContractConfig).toBe(true);
    expect(unconfBranches.allowed).toBe(false);
    expect(unconfBranches.intLimit).toBe(0n);

    // Authorized MFA finance admin configures time-bounded contract overrides for Org A
    const ovStart = new Date("2026-12-01T00:00:00.000Z");
    const ovExpiry = new Date("2026-12-10T00:00:00.000Z");
    const branchOv = await grantEntitlementOverride({
      actor: actorFin,
      input: {
        ownerType: "ORGANIZATION",
        ownerOrganizationId: orgAId,
        category: "ENTERPRISE",
        featureKey: "ORG_BRANCH_LIMIT",
        valueType: "INTEGER",
        intLimit: 12,
        reason: `Contract ${RUN_ID} branches`,
        startsAt: ovStart,
        expiresAt: ovExpiry,
      },
      requestId: `ov-branch-${RUN_ID}`,
      prisma,
    });

    const entWithOv = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "ENTERPRISE",
      organizationId: orgAId,
      now: new Date("2026-12-05T00:00:00.000Z"),
      requestId: `ent-with-ov-${RUN_ID}`,
      prisma,
    });
    expect(evaluateFeatureFromSnapshot("ORG_BRANCH_LIMIT", entWithOv).intLimit).toBe(
      12n,
    );

    // Override expiration reverts automatically without leaking privileges
    const entAfterOvExp = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "ENTERPRISE",
      organizationId: orgAId,
      now: new Date("2026-12-11T00:00:00.000Z"),
      requestId: `ent-after-ov-${RUN_ID}`,
      prisma,
    });
    expect(
      evaluateFeatureFromSnapshot("ORG_BRANCH_LIMIT", entAfterOvExp).allowed,
    ).toBe(false);

    // Grace-period & expired workspace isolation
    await markSubscriptionPastDueAndGrace({
      actor: actorFin,
      subscriptionId: custCheckout.subscriptionId,
      graceDays: 7,
      now: new Date("2026-12-12T00:00:00.000Z"),
      requestId: `ent-grace-${RUN_ID}`,
      prisma,
    });
    const entInGrace = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "ENTERPRISE",
      organizationId: orgAId,
      now: new Date("2026-12-15T00:00:00.000Z"),
      requestId: `ent-in-grace-${RUN_ID}`,
      prisma,
    });
    expect(entInGrace.inGracePeriod).toBe(true);
    expect(entInGrace.canExpandWorkspaceResources).toBe(false);

    // After grace window passes -> expires inline to restricted workspace recovery mode
    const entExpired = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "ENTERPRISE",
      organizationId: orgAId,
      now: new Date("2026-12-25T00:00:00.000Z"),
      requestId: `ent-after-grace-${RUN_ID}`,
      prisma,
    });
    expect(entExpired.effectiveStatus).toBe("EXPIRED");
    expect(entExpired.restrictedWorkspaceRecoveryMode).toBe(true);
    expect(entExpired.canExpandWorkspaceResources).toBe(false);

    await revokeEntitlementOverride({
      actor: actorFin,
      input: { overrideId: branchOv.id, reason: "Cleanup" },
      requestId: `ov-rev-${RUN_ID}`,
      prisma,
    });
  });

  it("2. Enforces atomic usage metering, concurrent race safety, idempotency, reservations, period resets & plan-switch anti-abuse", async () => {
    const prisma = getPrismaClient();
    const actorC = (await resolveAuthenticatedActor(
      new Headers({ cookie: userCCookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;

    // User C starts on PATIENT_FREE (10 AI units/month)
    await activateFreeSubscription({
      actor: actorC,
      input: { category: "PATIENT", planCode: "PATIENT_FREE" },
      requestId: `uc-free-${RUN_ID}`,
      prisma,
    });

    const janDate = new Date("2026-01-15T10:00:00.000Z");

    // 1. Concurrent consumption race: 15 concurrent 1-unit requests against limit=10 -> EXACTLY 10 succeed!
    const concurrentOutcomes = await Promise.allSettled(
      Array.from({ length: 15 }, (_, idx) =>
        consumeUsageQuota({
          actor: actorC,
          input: {
            category: "PATIENT",
            metricKey: "AI_USAGE_QUOTA",
            units: 1,
            idempotencyKey: `race-${RUN_ID}-${idx}`,
          },
          now: janDate,
          requestId: `uc-race-${idx}-${RUN_ID}`,
          prisma,
        }),
      ),
    );
    const fulfilled = concurrentOutcomes.filter((r) => r.status === "fulfilled");
    const rejected = concurrentOutcomes.filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(10);
    expect(rejected.length).toBe(5);

    const summaryFull = await getUsageSummaryForOwner({
      actor: actorC,
      category: "PATIENT",
      metricKey: "AI_USAGE_QUOTA",
      now: janDate,
      requestId: `uc-sum-full-${RUN_ID}`,
      prisma,
    });
    expect(summaryFull.consumedUnits).toBe("10");
    expect(summaryFull.remainingUnits).toBe("0");

    // 2. Plan-switch & interval-switch anti-abuse: upgrade to PATIENT_PLUS (100 limit) in same month
    // Consumed count MUST stay 10 (remaining = 90, NOT 100)!
    const upgCheckout = await requestPaidSubscriptionCheckout({
      actor: actorC,
      input: {
        category: "PATIENT",
        planCode: "PATIENT_PLUS",
        billingInterval: "MONTHLY",
      },
      now: janDate,
      requestId: `uc-plus-chk-${RUN_ID}`,
      prisma,
    });
    await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: upgCheckout.subscriptionId,
      paymentConfirmationRef: `UC-PLUS-${RUN_ID}`,
      now: janDate,
      requestId: `uc-plus-conf-${RUN_ID}`,
      prisma,
    });

    // Idempotent consumption replay test (5 units with same key twice)
    const idemConsume1 = await consumeUsageQuota({
      actor: actorC,
      input: {
        category: "PATIENT",
        metricKey: "AI_USAGE_QUOTA",
        units: 5,
        idempotencyKey: `idem-5-${RUN_ID}`,
      },
      now: janDate,
      requestId: `uc-idem-1-${RUN_ID}`,
      prisma,
    });
    const idemConsume2 = await consumeUsageQuota({
      actor: actorC,
      input: {
        category: "PATIENT",
        metricKey: "AI_USAGE_QUOTA",
        units: 5,
        idempotencyKey: `idem-5-${RUN_ID}`,
      },
      now: janDate,
      requestId: `uc-idem-2-${RUN_ID}`,
      prisma,
    });
    expect(idemConsume1.idempotentReplay).toBe(false);
    expect(idemConsume2.idempotentReplay).toBe(true);
    expect(idemConsume2.consumedUnits).toBe("15"); // 10 + 5 once!
    expect(idemConsume2.remainingUnits).toBe("85"); // 100 - 15 = 85

    // Switch interval from MONTHLY to ANNUAL mid-month -> consumed stays 15!
    const annualUpgrade = await requestPaidSubscriptionCheckout({
      actor: actorC,
      input: {
        category: "PATIENT",
        planCode: "PATIENT_PLUS",
        billingInterval: "ANNUAL",
      },
      now: janDate,
      requestId: `uc-ann-chk-${RUN_ID}`,
      prisma,
    });
    await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: annualUpgrade.subscriptionId,
      paymentConfirmationRef: `UC-ANN-${RUN_ID}`,
      now: janDate,
      requestId: `uc-ann-conf-${RUN_ID}`,
      prisma,
    });

    // 3. Reserve -> Partial Commit -> Release lifecycle
    const resv = await reserveUsageQuota({
      actor: actorC,
      input: {
        category: "PATIENT",
        metricKey: "AI_USAGE_QUOTA",
        units: 10,
        idempotencyKey: `resv-10-${RUN_ID}`,
      },
      now: janDate,
      requestId: `uc-resv-${RUN_ID}`,
      prisma,
    });
    expect(resv.reservedUnits).toBe("10");
    expect(resv.remainingUnits).toBe("75"); // 100 - 15 - 10

    const commitPartial = await commitUsageReservation({
      actor: actorC,
      input: {
        category: "PATIENT",
        reservationId: resv.recordId,
        units: 4,
        idempotencyKey: `commit-4-${RUN_ID}`,
      },
      now: janDate,
      requestId: `uc-commit-${RUN_ID}`,
      prisma,
    });
    expect(commitPartial.consumedUnits).toBe("19"); // 15 + 4
    expect(commitPartial.reservedUnits).toBe("6");

    const releaseRest = await releaseUsageReservation({
      actor: actorC,
      input: {
        category: "PATIENT",
        reservationId: resv.recordId,
        units: 6,
        idempotencyKey: `rel-6-${RUN_ID}`,
      },
      now: janDate,
      requestId: `uc-rel-${RUN_ID}`,
      prisma,
    });
    expect(releaseRest.consumedUnits).toBe("19");
    expect(releaseRest.reservedUnits).toBe("0");
    expect(releaseRest.remainingUnits).toBe("81");

    // Over-release rejected
    await expect(
      releaseUsageReservation({
        actor: actorC,
        input: {
          category: "PATIENT",
          reservationId: resv.recordId,
          units: 1,
          idempotencyKey: `rel-over-${RUN_ID}`,
        },
        now: janDate,
        requestId: `uc-rel-over-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // 4. Calendar month reset for ANNUAL subscriber: Feb 2026 resets consumed to 0 with full 100 quota!
    const febDate = new Date("2026-02-02T00:00:00.000Z");
    const febSummary = await getUsageSummaryForOwner({
      actor: actorC,
      category: "PATIENT",
      metricKey: "AI_USAGE_QUOTA",
      now: febDate,
      requestId: `uc-feb-sum-${RUN_ID}`,
      prisma,
    });
    expect(febSummary.consumedUnits).toBe("0");
    expect(febSummary.remainingUnits).toBe("100");

    // 5. usage_records immutability trigger blocks UPDATE and DELETE
    await expect(
      migratorDb.prisma.$executeRaw`
        UPDATE public.usage_records SET units = 999 WHERE id = ${resv.recordId}::uuid
      `,
    ).rejects.toThrow();
    await expect(
      migratorDb.prisma.$executeRaw`
        DELETE FROM public.usage_records WHERE id = ${resv.recordId}::uuid
      `,
    ).rejects.toThrow();
  });

  it("3. Enforces organization staff seats, branch limits, invitation capacity, membership activation & post-downgrade preservation", async () => {
    const prisma = getPrismaClient();
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;

    // Org B starts with NO subscription -> restricted recovery mode -> creating 2nd branch fails!
    await expect(
      createOrganizationBranch({
        actor: actorB,
        organizationId: orgBId,
        input: { code: "NO_SUB_B", name: "Blocked Branch" },
        requestId: `orgb-nosub-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Activate ENTERPRISE_BUSINESS for Org B (25 seats, 5 branches)
    const t0 = new Date("2026-12-01T00:00:00.000Z");
    const busCheckout = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "ENTERPRISE",
        organizationId: orgBId,
        planCode: "ENTERPRISE_BUSINESS",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `orgb-bus-chk-${RUN_ID}`,
      prisma,
    });
    await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: busCheckout.subscriptionId,
      paymentConfirmationRef: `ORGB-BUS-${RUN_ID}`,
      now: t0,
      requestId: `orgb-bus-conf-${RUN_ID}`,
      prisma,
    });

    // Org B now has primary + 1 new branch (2 <= 5 allowed)
    const branch2 = await createOrganizationBranch({
      actor: actorB,
      organizationId: orgBId,
      input: { code: "MIRPUR", name: "Mirpur Diagnostic Wing" },
      requestId: `orgb-br2-${RUN_ID}`,
      prisma,
    });
    expect(branch2.code).toBe("MIRPUR");

    // Invite & accept staff member under BUSINESS
    const staffEmail = syntheticEmail("orgb.staff");
    await registerVerifiedUser(staffEmail, "OrgB Staff");
    const staffCookies = await signInCookies(staffEmail);
    const staffActor = (await resolveAuthenticatedActor(
      new Headers({ cookie: staffCookies }),
    ))!;

    clearTestMailbox();
    await createOrganizationInvitation({
      actor: actorB,
      organizationId: orgBId,
      input: { email: staffEmail, role: "RECEPTIONIST" },
      requestId: `orgb-inv-1-${RUN_ID}`,
      prisma,
    });
    const staffToken = getTestMailboxMessages(staffEmail).find(
      (m) => m.kind === "ORGANIZATION_INVITATION",
    )?.testMeta?.token;
    expect(staffToken).toBeTruthy();
    const accepted = await acceptOrganizationInvitation({
      actor: staffActor,
      input: { token: staffToken! },
      requestId: `orgb-acc-1-${RUN_ID}`,
      prisma,
    });
    expect(accepted.organizationId).toBe(orgBId);

    // Simulate downgrade from BUSINESS to STARTER (maxBranches=1, maxStaffSeats=5)
    // Org B now has 2 active branches (> STARTER cap 1) and 2 active members (< 5)
    await cancelSubscription({
      actor: actorB,
      input: {
        category: "ENTERPRISE",
        organizationId: orgBId,
        subscriptionId: busCheckout.subscriptionId,
        immediate: true,
        reason: "Testing downgrade capacity transition",
      },
      requestId: `orgb-bus-cancel-${RUN_ID}`,
      prisma,
    });
    const starterCheckout = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "ENTERPRISE",
        organizationId: orgBId,
        planCode: "ENTERPRISE_STARTER",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `orgb-st-chk-${RUN_ID}`,
      prisma,
    });
    await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: starterCheckout.subscriptionId,
      paymentConfirmationRef: `ORGB-ST-${RUN_ID}`,
      now: t0,
      requestId: `orgb-st-conf-${RUN_ID}`,
      prisma,
    });

    // Existing 2 branches MUST remain intact & readable after downgrade
    const branchesAfterDowngrade = await withTenantTransaction(
      prisma,
      {
        actorUserId: actorB.userId,
        organizationId: orgBTenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `orgb-br-read-${RUN_ID}`,
      },
      async (tx) => tx.organizationBranch.findMany({ where: { isActive: true } }),
    );
    expect(branchesAfterDowngrade.length).toBe(2);

    // Creating a 3rd branch blocked (`activeBranches: 2 >= limit: 1`)
    await expect(
      createOrganizationBranch({
        actor: actorB,
        organizationId: orgBId,
        input: { code: "GULSHAN", name: "Over-Cap Branch" },
        requestId: `orgb-br3-blk-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Staff seats on STARTER = 5 total: currently 2 occupied (Owner B + staffActor)
    // Inviting 3 more succeeds (total = 5), inviting 4th is blocked!
    const extraUsers = await Promise.all([
      registerVerifiedUser(syntheticEmail("orgb.s3"), "Staff 3"),
      registerVerifiedUser(syntheticEmail("orgb.s4"), "Staff 4"),
      registerVerifiedUser(syntheticEmail("orgb.s5"), "Staff 5"),
      registerVerifiedUser(syntheticEmail("orgb.s6"), "Staff 6"),
    ]);

    for (let i = 0; i < 3; i++) {
      await createOrganizationInvitation({
        actor: actorB,
        organizationId: orgBId,
        input: { email: extraUsers[i]!.email, role: "NURSE_STAFF" },
        requestId: `orgb-fill-${i}-${RUN_ID}`,
        prisma,
      });
    }

    await expect(
      createOrganizationInvitation({
        actor: actorB,
        organizationId: orgBId,
        input: { email: extraUsers[3]!.email, role: "NURSE_STAFF" },
        requestId: `orgb-overseat-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Test membership activation limit after seat reduction:
    // If Org B expires while a PENDING invitation still exists -> accepting fails & existing members stay preserved
    await expireSubscription({
      actor: actorFin,
      subscriptionId: starterCheckout.subscriptionId,
      requestId: `orgb-exp-for-act-${RUN_ID}`,
      prisma,
    });
    const pendingS3Token = getTestMailboxMessages(extraUsers[0]!.email).find(
      (m) => m.kind === "ORGANIZATION_INVITATION",
    )?.testMeta?.token;
    expect(pendingS3Token).toBeTruthy();
    const s3Cookies = await signInCookies(extraUsers[0]!.email);
    const s3Actor = (await resolveAuthenticatedActor(
      new Headers({ cookie: s3Cookies }),
    ))!;

    await expect(
      acceptOrganizationInvitation({
        actor: s3Actor,
        input: { token: pendingS3Token! },
        requestId: `orgb-exp-acc-blk-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Verify reactivating a REMOVED member also checks seat capacity when expired/at cap
    const staffMember = await withTenantTransaction(
      prisma,
      {
        actorUserId: actorB.userId,
        organizationId: orgBTenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `orgb-find-mem-${RUN_ID}`,
      },
      async (tx) =>
        tx.organizationMember.findFirstOrThrow({
          where: { userId: staffActor.userId },
        }),
    );
    await updateOrganizationMember({
      actor: actorB,
      organizationId: orgBId,
      memberId: staffMember.id,
      input: { status: "REMOVED" },
      requestId: `orgb-rem-${RUN_ID}`,
      prisma,
    });
    // Need MFA+recent auth for REMOVED->ACTIVE check; actorB is verified, wait: removing didn't require MFA, let's ensure reactivating hits seat cap cleanly
    await expect(
      updateOrganizationMember({
        actor: actorB,
        organizationId: orgBId,
        memberId: staffMember.id,
        input: { status: "ACTIVE" },
        requestId: `orgb-react-blk-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);
  });

  it("4. Enforces coupon lifecycle, concurrent redemption limits, CUSTOM_QUOTE protection, cross-tenant FORCE RLS & settlement boundary", async () => {
    const prisma = getPrismaClient();
    const actorA = (await resolveAuthenticatedActor(
      new Headers({ cookie: userACookies }),
    ))!;
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;
    const actorC = (await resolveAuthenticatedActor(
      new Headers({ cookie: userCCookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;

    const now = new Date("2026-12-05T12:00:00.000Z");

    // 1. Unauthorized customer CANNOT create coupons
    await expect(
      createCoupon({
        actor: actorA,
        input: {
          code: `${RUN_ID}_FORGED`,
          displayName: "Forged",
          discountType: "PERCENTAGE_BPS",
          discountBps: 5000,
          validFrom: now,
        },
        requestId: `cpn-unauth-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // 2. Authorized MFA finance admin creates category/plan/cap-restricted coupons
    const docPctCode = `${RUN_ID}_DOC15`;
    await createCoupon({
      actor: actorFin,
      input: {
        code: docPctCode,
        displayName: "Doctor Pro 15% Off",
        discountType: "PERCENTAGE_BPS",
        discountBps: 1_500, // 15%
        validFrom: new Date("2026-12-01T00:00:00.000Z"),
        validUntil: new Date("2026-12-31T23:59:59.000Z"),
        restrictedCategory: "DOCTOR",
        eligiblePlanCodes: ["DOCTOR_PRO"],
        eligibleIntervals: ["MONTHLY"],
        maxGlobalRedemptions: 2,
        maxPerOwnerRedemptions: 1,
        firstPurchaseOnly: true,
      },
      requestId: `cpn-create-doc-${RUN_ID}`,
      prisma,
    });

    const expiredCode = `${RUN_ID}_OLD`;
    await createCoupon({
      actor: actorFin,
      input: {
        code: expiredCode,
        displayName: "Expired Promo",
        discountType: "FIXED_BDT_MINOR",
        discountMinor: "5000",
        validFrom: new Date("2026-10-01T00:00:00.000Z"),
        validUntil: new Date("2026-11-01T00:00:00.000Z"),
      },
      requestId: `cpn-create-exp-${RUN_ID}`,
      prisma,
    });

    // Validation checks: expired rejected, wrong category rejected, wrong plan/interval rejected
    await expect(
      validateCouponForTarget({
        actor: actorA,
        input: {
          code: expiredCode,
          category: "DOCTOR",
          planCode: "DOCTOR_PRO",
          billingInterval: "MONTHLY",
        },
        now,
        requestId: `cpn-val-exp-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    await expect(
      validateCouponForTarget({
        actor: actorA,
        input: {
          code: docPctCode,
          category: "PATIENT",
          planCode: "PATIENT_PLUS",
          billingInterval: "MONTHLY",
        },
        now,
        requestId: `cpn-val-cat-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    await expect(
      validateCouponForTarget({
        actor: actorA,
        input: {
          code: docPctCode,
          category: "DOCTOR",
          planCode: "DOCTOR_PRO",
          billingInterval: "ANNUAL",
        },
        now,
        requestId: `cpn-val-int-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Valid preview on DOCTOR_PRO MONTHLY (109900 or 99900 depending on catalog v1) -> does NOT activate
    const preview = await validateCouponForTarget({
      actor: actorA,
      input: {
        code: docPctCode,
        category: "DOCTOR",
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
      },
      now,
      requestId: `cpn-val-ok-${RUN_ID}`,
      prisma,
    });
    expect(preview.valid).toBe(true);
    expect(preview.subscriptionActivated).toBe(false);
    expect(BigInt(preview.discountAmountMinor)).toBeGreaterThan(0n);

    // Upgrade checkout from DOCTOR_FREE keeps FREE active with pendingUpgradePlanCode awaiting settlement (never self-activates PRO)
    const docCheckoutA = await requestPaidSubscriptionCheckout({
      actor: actorA,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
      },
      now,
      requestId: `doc-chk-a-${RUN_ID}`,
      prisma,
    });
    expect(docCheckoutA.status).toBe("ACTIVE");
    expect(docCheckoutA.pendingUpgradePlanCode).toBe("DOCTOR_PRO");
    expect(docCheckoutA.awaitingPaymentConfirmation).toBe(true);

    const resvA = await reserveCouponForCheckout({
      actor: actorA,
      input: {
        code: docPctCode,
        subscriptionId: docCheckoutA.subscriptionId,
        idempotencyKey: `resv-a-${RUN_ID}`,
      },
      now,
      requestId: `cpn-resv-a-${RUN_ID}`,
      prisma,
    });
    expect(resvA.status).toBe("RESERVED");
    expect(resvA.subscriptionStatusUnchanged).toBe("ACTIVE");

    // Coupon reservation alone STILL leaves Doctor at FREE (0 AI quota), not DOCTOR_PRO!
    const preSettlementDocEnt = await resolveEffectiveEntitlements({
      actor: actorA,
      category: "DOCTOR",
      now,
      requestId: `doc-pre-settle-${RUN_ID}`,
      prisma,
    });
    expect(preSettlementDocEnt.effectiveTierCode).toBe("FREE");
    expect(evaluateFeatureFromSnapshot("AI_USAGE_QUOTA", preSettlementDocEnt).intLimit).toBe(0n);

    // Duplicate per-owner reservation on different idempotencyKey rejected (maxPerOwnerRedemptions=1)
    await expect(
      reserveCouponForCheckout({
        actor: actorA,
        input: {
          code: docPctCode,
          subscriptionId: docCheckoutA.subscriptionId,
          idempotencyKey: `resv-a-dup-${RUN_ID}`,
        },
        now,
        requestId: `cpn-resv-a-dup-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Cannot finalize coupon while subscription is still INCOMPLETE
    await expect(
      finalizeCouponRedemption({
        actor: actorFin,
        redemptionId: resvA.redemptionId,
        now,
        requestId: `cpn-fin-premature-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Non-finance actor cannot confirm paid settlement
    await expect(
      confirmPaidSubscriptionActivation({
        actor: actorA,
        subscriptionId: docCheckoutA.subscriptionId,
        paymentConfirmationRef: "FORGED_REF",
        now,
        requestId: `forged-settle-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Verified finance settlement activates subscription AND atomically finalizes RESERVED coupon -> REDEEMED!
    const settledA = await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: docCheckoutA.subscriptionId,
      paymentConfirmationRef: `SETTLED-CPN-${RUN_ID}`,
      now,
      requestId: `fin-settle-a-${RUN_ID}`,
      prisma,
    });
    expect(settledA.status).toBe("ACTIVE");

    const redeemedRow = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: actorA.userId,
        actorScope: "DOCTOR",
        requestId: `read-redeemed-${RUN_ID}`,
      },
      async (tx) =>
        tx.couponRedemption.findUniqueOrThrow({
          where: { id: resvA.redemptionId },
        }),
    );
    expect(redeemedRow.status).toBe("REDEEMED");

    // Finalized REDEEMED row is immutable via PostgreSQL trigger (even for SYSTEM scope)
    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "SYSTEM",
          requestId: `mut-redeemed-${RUN_ID}`,
        },
        async (tx) =>
          tx.couponRedemption.update({
            where: { id: resvA.redemptionId },
            data: { status: "RELEASED" },
          }),
      ),
    ).rejects.toThrow();

    // Concurrent global limit check: maxGlobalRedemptions=2 (1 already redeemed by A -> only 1 slot left!)
    // Have B and C both create DOCTOR_PRO INCOMPLETE checkouts and race for the last slot!
    const chkB = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
      },
      now,
      requestId: `doc-chk-b-${RUN_ID}`,
      prisma,
    });
    expect(chkB.status).toBe("INCOMPLETE");
    const chkC = await requestPaidSubscriptionCheckout({
      actor: actorC,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
      },
      now,
      requestId: `doc-chk-c-${RUN_ID}`,
      prisma,
    });
    expect(chkC.status).toBe("INCOMPLETE");

    const raceResults = await Promise.allSettled([
      reserveCouponForCheckout({
        actor: actorB,
        input: {
          code: docPctCode,
          subscriptionId: chkB.subscriptionId,
          idempotencyKey: `race-b-${RUN_ID}`,
        },
        now,
        requestId: `cpn-race-b-${RUN_ID}`,
        prisma,
      }),
      reserveCouponForCheckout({
        actor: actorC,
        input: {
          code: docPctCode,
          subscriptionId: chkC.subscriptionId,
          idempotencyKey: `race-c-${RUN_ID}`,
        },
        now,
        requestId: `cpn-race-c-${RUN_ID}`,
        prisma,
      }),
    ]);
    const winners = raceResults.filter((r) => r.status === "fulfilled");
    const losers = raceResults.filter((r) => r.status === "rejected");
    expect(winners.length).toBe(1);
    expect(losers.length).toBe(1);

    // Winner can release reservation, freeing capacity cleanly, and deactivate toggle works
    const winnerRedemptionId = (
      winners[0] as PromiseFulfilledResult<{ redemptionId: string }>
    ).value.redemptionId;
    const winnerActor =
      raceResults[0]?.status === "fulfilled" ? actorB : actorC;
    await releaseCouponReservation({
      actor: winnerActor,
      input: {
        redemptionId: winnerRedemptionId,
        reason: "Customer changed mind before settlement",
      },
      now,
      requestId: `cpn-rel-win-${RUN_ID}`,
      prisma,
    });

    await setCouponActiveState({
      actor: actorFin,
      input: { code: docPctCode, isActive: false },
      requestId: `cpn-deact-${RUN_ID}`,
      prisma,
    });

    // Cross-tenant FORCE RLS isolation on usage & coupons:
    // Org A tenant transaction CANNOT see Org B usage meters or coupon redemptions!
    const orgAScopedMeters = await withTenantTransaction(
      prisma,
      {
        actorUserId: actorA.userId,
        organizationId: orgATenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `rls-org-a-usage-${RUN_ID}`,
      },
      async (tx) => tx.usageMeter.findMany(),
    );
    expect(
      orgAScopedMeters.every((m) => m.ownerOrganizationId === orgAId),
    ).toBe(true);

    // User A account transaction CANNOT see User C's usage meters or records!
    const userAScopedMeters = await withUserAccountTransaction(
      prisma,
      {
        actorUserId: actorA.userId,
        actorScope: "PATIENT",
        requestId: `rls-user-a-usage-${RUN_ID}`,
      },
      async (tx) => tx.usageMeter.findMany(),
    );
    expect(userAScopedMeters.every((m) => m.ownerUserId === actorA.userId)).toBe(
      true,
    );

    // Non-admin SQL client CANNOT insert/update coupons directly via RLS
    await expect(
      withTenantTransaction(
        prisma,
        {
          actorUserId: actorA.userId,
          organizationId: orgATenantId,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `rls-forged-cpn-${RUN_ID}`,
        },
        async (tx) =>
          tx.coupon.create({
            data: {
              code: `${RUN_ID}_SQL_HACK`,
              displayName: "SQL Hack",
              discountType: "FIXED_BDT_MINOR",
              discountMinor: 100n,
              validFrom: now,
              createdByUserId: actorA.userId,
            },
          }),
      ),
    ).rejects.toThrow();

    // Non-admin CANNOT directly promote coupon_redemption status to REDEEMED via SQL UPDATE (RLS WITH CHECK blocks)
    await expect(
      withUserAccountTransaction(
        prisma,
        {
          actorUserId: winnerActor.userId,
          actorScope: "DOCTOR",
          requestId: `rls-promo-cpn-${RUN_ID}`,
        },
        async (tx) =>
          tx.couponRedemption.updateMany({
            where: { id: winnerRedemptionId },
            data: { status: "REDEEMED" },
          }),
      ),
    ).rejects.toThrow();

    // Custom enterprise coupon reduction to zero rejected by app AND DB check constraint
    const freeEntCode = `${RUN_ID}_FREE100`;
    const freeCoupon = await createCoupon({
      actor: actorFin,
      input: {
        code: freeEntCode,
        displayName: "100% Promo",
        discountType: "PERCENTAGE_BPS",
        discountBps: 10_000,
        validFrom: new Date("2026-12-01T00:00:00.000Z"),
      },
      requestId: `cpn-free100-${RUN_ID}`,
      prisma,
    });
    await expect(
      validateCouponForTarget({
        actor: actorA,
        input: {
          code: freeEntCode,
          category: "ENTERPRISE",
          organizationId: orgAId,
          planCode: "ENTERPRISE_ENTERPRISE",
          billingInterval: "ANNUAL",
          customAgreedAmountMinor: "12000000",
        },
        now,
        requestId: `cpn-zero-cust-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    // firstPurchaseOnly blocks actorA after their first paid DOCTOR_PRO subscription
    const repeatFirstCode = `${RUN_ID}_FIRST`;
    await createCoupon({
      actor: actorFin,
      input: {
        code: repeatFirstCode,
        displayName: "First Purchase Only",
        discountType: "FIXED_BDT_MINOR",
        discountMinor: "5000",
        validFrom: new Date("2026-12-01T00:00:00.000Z"),
        firstPurchaseOnly: true,
      },
      requestId: `cpn-first-only-${RUN_ID}`,
      prisma,
    });
    await expect(
      validateCouponForTarget({
        actor: actorA,
        input: {
          code: repeatFirstCode,
          category: "DOCTOR",
          planCode: "DOCTOR_ELITE",
          billingInterval: "MONTHLY",
        },
        now,
        requestId: `cpn-first-reject-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Direct insert of 0 final_amount_minor for CUSTOM_QUOTE blocked by CHECK constraint
    await expect(
      withPlatformSystemTransaction(
        prisma,
        {
          actorUserId: actorFin.userId,
          actorScope: "SYSTEM",
          requestId: `chk-zero-sql-${RUN_ID}`,
        },
        async (tx) =>
          tx.couponRedemption.create({
            data: {
              couponId: freeCoupon.id,
              subscriptionId: settledA.id,
              ownerType: "USER",
              ownerUserId: actorA.userId,
              category: "DOCTOR",
              planCode: "ENTERPRISE_ENTERPRISE",
              billingInterval: "ANNUAL",
              pricingMode: "CUSTOM_QUOTE",
              originalAmountMinor: 100_000n,
              discountAmountMinor: 100_000n,
              finalAmountMinor: 0n,
              status: "RESERVED",
              actorUserId: actorA.userId,
              requestId: `chk-zero-sql-${RUN_ID}`,
            },
          }),
      ),
    ).rejects.toThrow();
  });
});

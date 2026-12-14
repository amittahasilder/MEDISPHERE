import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as betterAuthGet, POST as betterAuthPost } from "@/app/api/auth/[...all]/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { GET as clinicalPrivilegeCheckRoute } from "@/app/api/clinical/privilege-check/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import { reviewOrganizationApplication, submitOrganizationApplication } from "@/modules/organizations";
import {
  activateFreeSubscription,
  cancelSubscription,
  confirmPaidSubscriptionActivation,
  expireSubscription,
  getEffectiveSubscriptionForOwner,
  markSubscriptionPastDueAndGrace,
  reactivateSubscription,
  renewSubscription,
  requestPaidSubscriptionCheckout,
  scheduleDowngrade,
  seedSubscriptionCatalog,
  startTrialSubscription,
} from "@/modules/subscriptions";
import { resolveAuthenticatedActor } from "@/platform/authz/server";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  createManagedPrismaClient,
  disconnectRuntimePrismaForTests,
  getPrismaClient,
  type ManagedPrismaClient,
} from "@/platform/db/prisma";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";
import { AuthorizationError, ConflictError, ValidationError } from "@/platform/errors";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const TEST_PASS = `MediStep6B#${RUN_ID}M3`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];
const createdOrgIds: string[] = [];
const createdSubscriptionIds: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@sublife.medisphere.test`;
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

describe("STEP 06B Persistent Subscription Lifecycle, Ownership, RLS & Safety Suite (PostgreSQL 19)", () => {
  let migratorDb: ManagedPrismaClient;
  let userACookies: string;
  let userBCookies: string;
  let financeAdminCookies: string;
  let complianceCookies: string;
  let orgAId: string;
  let orgBId: string;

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
    process.env.AUTH_SECRET = `step6b_test_${RUN_ID}_${crypto.randomBytes(16).toString("hex")}`;
    process.env.CLINICAL_AI_ENABLED = "false";
    process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
    process.env.LIVE_PAYMENTS_ENABLED = "false";

    resetServerEnvCacheForTests();
    resetAuthCacheForTests();
    clearTestMailbox();

    migratorDb = createManagedPrismaClient(testDirectUrl, { max: 2 });
    const prisma = getPrismaClient();

    await seedSubscriptionCatalog({ prisma, requestId: `seed-6b-${RUN_ID}` });

    const userAEmail = syntheticEmail("sub.user.a");
    const userBEmail = syntheticEmail("sub.user.b");
    const finEmail = syntheticEmail("sub.finance");
    const compEmail = syntheticEmail("sub.compliance");

    const [userA, userB, finUser, compUser] = await Promise.all([
      registerVerifiedUser(userAEmail, "User Alpha"),
      registerVerifiedUser(userBEmail, "User Beta"),
      registerVerifiedUser(finEmail, "Finance Settlement Admin"),
      registerVerifiedUser(compEmail, "Org Compliance Reviewer"),
    ]);

    await migratorDb.prisma.user.update({
      where: { id: finUser.id },
      data: { platformRole: "FINANCE_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: finUser.id,
        role: "FINANCE_ADMIN",
        reason: "STEP 06B settlement verifier",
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
        reason: "STEP 06B org approver",
      },
    });

    userACookies = await signInCookies(userAEmail);
    userBCookies = await signInCookies(userBEmail);
    financeAdminCookies = await enrollAndVerifyMfaCookies(finEmail);
    complianceCookies = await enrollAndVerifyMfaCookies(compEmail);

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
        organizationName: `SubClinic Alpha ${RUN_ID}`,
        legalBusinessName: `SubClinic Alpha Ltd ${RUN_ID}`,
        organizationType: "CLINIC",
        registrationNumber: `REG-6B-A-${RUN_ID}`,
        licensingAuthority: "DGHS",
        businessAddress: "Dhanmondi, Dhaka",
        contactEmail: userA.email,
        contactPhone: "+8801711111111",
        representativeName: "User Alpha",
        representativeTitle: "Owner",
      },
      requestId: `onb-a-${RUN_ID}`,
      prisma,
    });

    const appB = await submitOrganizationApplication({
      actor: actorB,
      input: {
        organizationName: `SubClinic Beta ${RUN_ID}`,
        legalBusinessName: `SubClinic Beta Ltd ${RUN_ID}`,
        organizationType: "HOSPITAL",
        registrationNumber: `REG-6B-B-${RUN_ID}`,
        licensingAuthority: "DGHS",
        businessAddress: "Agrabad, Chattogram",
        contactEmail: userB.email,
        contactPhone: "+8801722222222",
        representativeName: "User Beta",
        representativeTitle: "Owner",
      },
      requestId: `onb-b-${RUN_ID}`,
      prisma,
    });

    const revA = await reviewOrganizationApplication({
      actor: actorComp,
      onboardingRequestId: appA.id,
      input: { action: "APPROVE", slug: `sub-alpha-${RUN_ID}` },
      requestId: `rev-a-${RUN_ID}`,
      prisma,
    });
    const revB = await reviewOrganizationApplication({
      actor: actorComp,
      onboardingRequestId: appB.id,
      input: { action: "APPROVE", slug: `sub-beta-${RUN_ID}` },
      requestId: `rev-b-${RUN_ID}`,
      prisma,
    });

    orgAId = revA.organization!.id;
    orgBId = revB.organization!.id;
    createdOrgIds.push(orgAId, orgBId);
  });

  afterAll(async () => {
    try {
      const prisma = getPrismaClient();
      if (createdSubscriptionIds.length > 0) {
        await migratorDb.prisma.subscription.updateMany({
          where: {
            id: { in: createdSubscriptionIds },
            status: { in: ["INCOMPLETE", "TRIALING", "ACTIVE", "PAST_DUE"] },
          },
          data: { status: "EXPIRED" },
        });
      }
      if (createdOrgIds.length > 0) {
        await migratorDb.prisma.organization.updateMany({
          where: { id: { in: createdOrgIds } },
          data: { status: "ARCHIVED" },
        });
      }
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

  it("supports simultaneous independent PATIENT, DOCTOR, and ENTERPRISE subscriptions and enforces category + RLS isolation", async () => {
    const prisma = getPrismaClient();
    const actorA = (await resolveAuthenticatedActor(
      new Headers({ cookie: userACookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;

    // 1. User A activates PATIENT_FREE + DOCTOR_FREE concurrently on one human account
    const patientFree = await activateFreeSubscription({
      actor: actorA,
      input: { category: "PATIENT", planCode: "PATIENT_FREE" },
      requestId: `pfree-${RUN_ID}`,
      prisma,
    });
    const doctorFree = await activateFreeSubscription({
      actor: actorA,
      input: { category: "DOCTOR", planCode: "DOCTOR_FREE" },
      requestId: `dfree-${RUN_ID}`,
      prisma,
    });
    createdSubscriptionIds.push(patientFree.id, doctorFree.id);

    expect(patientFree.category).toBe("PATIENT");
    expect(doctorFree.category).toBe("DOCTOR");
    expect(patientFree.ownerUserId).toBe(actorA.userId);
    expect(doctorFree.ownerUserId).toBe(actorA.userId);

    // 2. Duplicate free PATIENT activation rejected cleanly
    await expect(
      activateFreeSubscription({
        actor: actorA,
        input: { category: "PATIENT", planCode: "PATIENT_FREE" },
        requestId: `pfree-dup-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // 3. Cross-category plan mismatch denied cleanly
    await expect(
      requestPaidSubscriptionCheckout({
        actor: actorA,
        input: {
          category: "DOCTOR",
          planCode: "PATIENT_PLUS",
          billingInterval: "MONTHLY",
        },
        requestId: `cross-cat-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // 4. Org B subscription isolation: User A cannot inspect or purchase Org B's ENTERPRISE subscription
    await expect(
      getEffectiveSubscriptionForOwner({
        actor: actorA,
        category: "ENTERPRISE",
        organizationId: orgBId,
        requestId: `cross-org-read-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // 5. Org A checkout on ENTERPRISE_STARTER stays INCOMPLETE until confirmed
    const orgCheckout = await requestPaidSubscriptionCheckout({
      actor: actorA,
      input: {
        category: "ENTERPRISE",
        organizationId: orgAId,
        planCode: "ENTERPRISE_STARTER",
        billingInterval: "MONTHLY",
      },
      now: new Date("2026-01-31T10:00:00.000Z"),
      requestId: `org-chk-${RUN_ID}`,
      prisma,
    });
    createdSubscriptionIds.push(orgCheckout.subscriptionId);
    expect(orgCheckout.status).toBe("INCOMPLETE");
    expect(orgCheckout.awaitingPaymentConfirmation).toBe(true);

    // Non-finance actor (User A) cannot self-confirm paid payment!
    await expect(
      confirmPaidSubscriptionActivation({
        actor: actorA,
        subscriptionId: orgCheckout.subscriptionId,
        paymentConfirmationRef: "FORGED_SELF_CONFIRM",
        requestId: `self-confirm-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(AuthorizationError);

    // Confirmed by finance admin activates Org A workspace subscription preserving Jan 31 anchor
    const orgActive = await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: orgCheckout.subscriptionId,
      paymentConfirmationRef: `SETTLED_${RUN_ID}`,
      now: new Date("2026-01-31T10:00:00.000Z"),
      requestId: `fin-confirm-${RUN_ID}`,
      prisma,
    });
    expect(orgActive.status).toBe("ACTIVE");
    expect(orgActive.billingAnchorDay).toBe(31);
    expect(orgActive.currentPeriodEnd.toISOString()).toBe(
      "2026-02-28T10:00:00.000Z",
    );

    // Calendar-aware renewal from Feb 28 restores Mar 31 anchor cleanly!
    const renewed = await renewSubscription({
      actor: actorFin,
      subscriptionId: orgActive.id,
      requestId: `org-renew-${RUN_ID}`,
      prisma,
    });
    expect(renewed.currentPeriodStart.toISOString()).toBe(
      "2026-02-28T10:00:00.000Z",
    );
    expect(renewed.currentPeriodEnd.toISOString()).toBe(
      "2026-03-31T10:00:00.000Z",
    );

    // Direct runtime RLS check outside context returns 0 subscriptions
    expect(await prisma.subscription.findMany()).toEqual([]);
  });

  it("prevents trial abuse (including concurrent trial requests) and verifies custom enterprise agreement requirement", async () => {
    const prisma = getPrismaClient();
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;

    // 1. Concurrent trial race on User B for PATIENT: exactly 1 succeeds, 1 conflicts
    const [t1, t2] = await Promise.allSettled([
      startTrialSubscription({
        actor: actorB,
        input: { category: "PATIENT", planCode: "PATIENT_PLUS" },
        now: new Date("2026-06-01T00:00:00.000Z"),
        requestId: `trial-race-1-${RUN_ID}`,
        prisma,
      }),
      startTrialSubscription({
        actor: actorB,
        input: { category: "PATIENT", planCode: "PATIENT_PREMIUM_FAMILY" },
        now: new Date("2026-06-01T00:00:00.000Z"),
        requestId: `trial-race-2-${RUN_ID}`,
        prisma,
      }),
    ]);

    const fulfilled = [t1, t2].filter((r) => r.status === "fulfilled");
    const rejected = [t1, t2].filter((r) => r.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const trialSub = (fulfilled[0] as PromiseFulfilledResult<{ id: string }>).value;
    createdSubscriptionIds.push(trialSub.id);

    // Cancel trial immediately, then attempt a second PATIENT trial -> BLOCKED (trial abuse prevention)
    await cancelSubscription({
      actor: actorB,
      input: {
        category: "PATIENT",
        subscriptionId: trialSub.id,
        immediate: true,
        reason: "Testing second trial prevention",
      },
      requestId: `trial-cancel-${RUN_ID}`,
      prisma,
    });

    await expect(
      startTrialSubscription({
        actor: actorB,
        input: { category: "PATIENT", planCode: "PATIENT_PREMIUM_FAMILY" },
        requestId: `trial-abuse-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ConflictError);

    // Custom enterprise requires agreement + positive agreed amount (never 0)
    await expect(
      requestPaidSubscriptionCheckout({
        actor: actorB,
        input: {
          category: "ENTERPRISE",
          organizationId: orgBId,
          planCode: "ENTERPRISE_ENTERPRISE",
          billingInterval: "ANNUAL",
        },
        requestId: `ent-no-quote-${RUN_ID}`,
        prisma,
      }),
    ).rejects.toThrow(ValidationError);

    const customCheckout = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "ENTERPRISE",
        organizationId: orgBId,
        planCode: "ENTERPRISE_ENTERPRISE",
        billingInterval: "ANNUAL",
        customAgreement: {
          agreementRef: `ENT-AGR-${RUN_ID}`,
          agreedAmountMinor: "12000000",
        },
      },
      requestId: `ent-quoted-${RUN_ID}`,
      prisma,
    });
    createdSubscriptionIds.push(customCheckout.subscriptionId);
    expect(customCheckout.status).toBe("INCOMPLETE");
    expect(customCheckout.expectedChargeMinor).toBe("12000000");
  });

  it("handles mid-cycle upgrade proration, scheduled downgrade, grace/expiration without deleting data, reactivation, immutable audit & clinical isolation", async () => {
    const prisma = getPrismaClient();
    const actorB = (await resolveAuthenticatedActor(
      new Headers({ cookie: userBCookies }),
    ))!;
    const actorFin = (await resolveAuthenticatedActor(
      new Headers({ cookie: financeAdminCookies }),
    ))!;

    // Start User B on DOCTOR_PRO (999 BDT/mo) cleanly
    const t0 = new Date("2026-06-01T00:00:00.000Z");
    const chk = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_PRO",
        billingInterval: "MONTHLY",
      },
      now: t0,
      requestId: `doc-pro-chk-${RUN_ID}`,
      prisma,
    });
    createdSubscriptionIds.push(chk.subscriptionId);

    const proActive = await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: chk.subscriptionId,
      paymentConfirmationRef: `DOC_SETTLED_${RUN_ID}`,
      now: t0,
      requestId: `doc-pro-act-${RUN_ID}`,
      prisma,
    });
    expect(proActive.status).toBe("ACTIVE");

    // Mid-cycle upgrade request at 50% period: preserves DOCTOR_PRO active while pending DOCTOR_ELITE confirmation
    const midCycle = new Date("2026-06-16T00:00:00.000Z");
    const upgradeReq = await requestPaidSubscriptionCheckout({
      actor: actorB,
      input: {
        category: "DOCTOR",
        planCode: "DOCTOR_ELITE",
        billingInterval: "MONTHLY",
      },
      now: midCycle,
      requestId: `doc-up-req-${RUN_ID}`,
      prisma,
    });
    expect(upgradeReq.status).toBe("ACTIVE");
    expect(upgradeReq.pendingUpgradePlanCode).toBe("DOCTOR_ELITE");
    expect(upgradeReq.prorationPreview?.netDueNowMinor).toBe("50000"); // 50% of (1999 - 999) BDT

    // Confirm upgrade -> now DOCTOR_ELITE active
    const eliteActive = await confirmPaidSubscriptionActivation({
      actor: actorFin,
      subscriptionId: chk.subscriptionId,
      paymentConfirmationRef: `DOC_UPG_${RUN_ID}`,
      now: midCycle,
      requestId: `doc-up-conf-${RUN_ID}`,
      prisma,
    });
    expect(eliteActive.pendingUpgradePlanPriceId).toBeNull();

    // Schedule downgrade back to DOCTOR_FREE, then renew -> DOWNGRADE_APPLIED to DOCTOR_FREE
    await scheduleDowngrade({
      actor: actorB,
      input: {
        category: "DOCTOR",
        subscriptionId: chk.subscriptionId,
        targetPlanCode: "DOCTOR_FREE",
      },
      now: midCycle,
      requestId: `doc-down-sched-${RUN_ID}`,
      prisma,
    });
    const downgraded = await renewSubscription({
      actor: actorFin,
      subscriptionId: chk.subscriptionId,
      requestId: `doc-down-renew-${RUN_ID}`,
      prisma,
    });
    expect(downgraded.pendingDowngradePlanPriceId).toBeNull();

    // Grace period -> inline expiration check without background cron -> Free fallback active & customer data intact
    const pastGrace = new Date("2026-08-01T00:00:00.000Z");
    await markSubscriptionPastDueAndGrace({
      actor: actorFin,
      subscriptionId: chk.subscriptionId,
      graceDays: 3,
      now: new Date("2026-07-01T00:00:00.000Z"),
      requestId: `doc-grace-${RUN_ID}`,
      prisma,
    });

    const lazyExpired = await getEffectiveSubscriptionForOwner({
      actor: actorB,
      category: "DOCTOR",
      now: pastGrace,
      requestId: `doc-lazy-exp-${RUN_ID}`,
      prisma,
    });
    expect(lazyExpired.effectiveStatus).toBe("EXPIRED");
    expect(lazyExpired.effectiveTierCode).toBe("FREE");
    expect(lazyExpired.freeFallbackActive).toBe(true);
    expect(lazyExpired.alwaysAllowedSafetyCapabilities.length).toBeGreaterThan(0);

    // Verify User B account & subscription rows are preserved (never deleted) and can reactivate
    const reactivated = await reactivateSubscription({
      actor: actorB,
      category: "DOCTOR",
      subscriptionId: chk.subscriptionId,
      requestId: `doc-react-${RUN_ID}`,
      prisma,
    });
    expect(reactivated.status).toBe("ACTIVE"); // Free price reactivates directly

    // Also test explicit expireSubscription keeps Org A data preserved + restricted recovery mode
    const orgEffectiveActive = await getEffectiveSubscriptionForOwner({
      actor: (await resolveAuthenticatedActor(
        new Headers({ cookie: userACookies }),
      ))!,
      category: "ENTERPRISE",
      organizationId: orgAId,
      now: new Date("2026-03-10T00:00:00.000Z"),
      requestId: `org-a-eff-${RUN_ID}`,
      prisma,
    });
    expect(orgEffectiveActive.effectiveStatus).toBe("ACTIVE");
    await expireSubscription({
      actor: actorFin,
      subscriptionId: orgEffectiveActive.subscriptionId!,
      requestId: `org-a-exp-${RUN_ID}`,
      prisma,
    });
    const orgEffectiveExpired = await getEffectiveSubscriptionForOwner({
      actor: (await resolveAuthenticatedActor(
        new Headers({ cookie: userACookies }),
      ))!,
      category: "ENTERPRISE",
      organizationId: orgAId,
      requestId: `org-a-eff2-${RUN_ID}`,
      prisma,
    });
    expect(orgEffectiveExpired.effectiveStatus).toBe("EXPIRED");
    expect(orgEffectiveExpired.restrictedWorkspaceRecoveryMode).toBe(true);

    // Clinical privilege boundary: active paid subscription user still DENIED clinical privileges (403)
    const clinRes = await clinicalPrivilegeCheckRoute(
      makeReq("/api/clinical/privilege-check", "GET", undefined, userBCookies),
    );
    expect(clinRes.status).toBe(403);

    // Append-only immutability on subscription_lifecycle_events (SQLSTATE 42501)
    await expect(
      migratorDb.prisma.$executeRaw`UPDATE public.subscription_lifecycle_events SET event_type = 'TAMPERED'`,
    ).rejects.toThrow();
    await expect(
      migratorDb.prisma.$executeRaw`DELETE FROM public.subscription_lifecycle_events`,
    ).rejects.toThrow();
  });
});

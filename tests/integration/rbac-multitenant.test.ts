import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as switchWorkspaceRoute } from "@/app/api/account/workspaces/route";
import { POST as reviewDoctorRoute } from "@/app/api/admin/doctors/[applicationId]/review/route";
import { GET as adminDoctorsQueueRoute } from "@/app/api/admin/doctors/route";
import { POST as reviewOrgRoute } from "@/app/api/admin/organizations/[id]/review/route";
import { POST as orgLifecycleStatusRoute } from "@/app/api/admin/organizations/[id]/status/route";
import { GET as adminOrgsQueueRoute } from "@/app/api/admin/organizations/route";
import { POST as assignPlatformRoleRoute } from "@/app/api/admin/roles/route";
import { GET as adminSecurityRoute } from "@/app/api/admin/security/route";
import {
  GET as betterAuthGet,
  POST as betterAuthPost,
} from "@/app/api/auth/[...all]/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { GET as clinicalPrivilegeCheckRoute } from "@/app/api/clinical/privilege-check/route";
import { POST as doctorApplicationRoute } from "@/app/api/doctor/application/route";
import { PATCH as updateBranchRoute } from "@/app/api/organization/branches/[branchId]/route";
import {
  GET as listBranchesRoute,
  POST as createBranchRoute,
} from "@/app/api/organization/branches/route";
import { POST as acceptInviteRoute } from "@/app/api/organization/invitations/accept/route";
import { POST as createInviteRoute } from "@/app/api/organization/invitations/route";
import {
  DELETE as deleteMemberRoute,
  PATCH as patchMemberRoute,
} from "@/app/api/organization/members/[memberId]/route";
import { GET as listMembersRoute } from "@/app/api/organization/members/route";
import { POST as transferOwnershipRoute } from "@/app/api/organization/members/transfer-ownership/route";
import { POST as submitOrgOnboardingRoute } from "@/app/api/organization/onboarding/route";
import {
  GET as getOrgSettingsRoute,
  PUT as putOrgSettingsRoute,
} from "@/app/api/organization/settings/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import {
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
import { withTenantTransaction } from "@/platform/db/tenant-context";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const TEST_PASS = `MediStep5#${RUN_ID}A9`;
const ORIGINAL_ENV = { ...process.env };
const createdEmails: string[] = [];
const createdOrgIds: string[] = [];

function syntheticEmail(label: string): string {
  const email = `${label}.${RUN_ID}@rbac.medisphere.test`;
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
  extraHeaders?: Record<string, string>,
): NextRequest {
  const headers = new Headers({
    origin: ORIGIN,
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(cookies ? { cookie: cookies } : {}),
    ...(extraHeaders ?? {}),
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
  const msg = getTestMailboxMessages(email).find(
    (m) => m.kind === "EMAIL_VERIFICATION",
  );
  const token = msg?.testMeta?.token;
  expect(token).toBeTruthy();

  const verRes = await betterAuthGet(
    new NextRequest(
      `${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(token!)}`,
      { headers: { origin: ORIGIN } },
    ),
  );
  expect(verRes.status).toBe(200);

  const prisma = getPrismaClient();
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return user;
}

async function signIn(email: string) {
  const res = await loginRoute(
    makeReq("/api/auth/login", "POST", { email, password: TEST_PASS }),
  );
  const json = (await res.json()) as Record<string, unknown>;
  return { res, cookies: extractCookies(res), json };
}

async function enrollAndVerifyMfaSession(email: string) {
  await getPrismaClient().rateLimit.deleteMany({});
  const firstLogin = await signIn(email);
  expect(firstLogin.res.status).toBe(200);

  const enableRes = await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/enable",
      "POST",
      { password: TEST_PASS, issuer: "MediSphere" },
      firstLogin.cookies,
    ),
  );
  expect(enableRes.status).toBe(200);
  const enableJson = (await enableRes.json()) as { totpURI?: string };
  const secret = new URL(enableJson.totpURI!).searchParams.get("secret")!;
  const code = generateTotpCode(secret);

  const verifyTotpRes = await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/verify-totp",
      "POST",
      { code, trustDevice: false },
      firstLogin.cookies,
    ),
  );
  expect(verifyTotpRes.status).toBe(200);

  // Fresh MFA-verified sign-in
  const challengeLogin = await signIn(email);
  expect(challengeLogin.json.twoFactorRequired).toBe(true);
  const mfaRes = await betterAuthPost(
    makeReq(
      "/api/auth/two-factor/verify-totp",
      "POST",
      { code: generateTotpCode(secret), trustDevice: false },
      challengeLogin.cookies,
    ),
  );
  expect(mfaRes.status).toBe(200);
  return {
    cookies: extractCookies(mfaRes, challengeLogin.cookies),
    totpSecret: secret,
  };
}

describe("STEP 05 Enterprise RBAC, ReBAC & Multi-Tenant Organization Security Suite (PostgreSQL 19)", () => {
  let migratorDb: ManagedPrismaClient;
  let singleConnAppDb: ManagedPrismaClient;

  let superAdminEmail: string;
  let superAdminId: string;
  let complianceEmail: string;
  let complianceId: string;
  let orgOwnerAEmail: string;
  let orgOwnerAId: string;
  let orgOwnerBEmail: string;
  let orgOwnerBId: string;

  let superAdminCookies: string;
  let complianceCookies: string;
  let orgOwnerACookies: string;
  let orgOwnerBCookies: string;

  let orgAId: string;
  let orgATenantId: string;
  let orgBId: string;
  let orgBTenantId: string;
  let orgAMainBranchId: string;
  let orgASecondBranchId: string;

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
    process.env.AUTH_SECRET = `step5_test_${RUN_ID}_${crypto.randomBytes(16).toString("hex")}`;
    process.env.CLINICAL_AI_ENABLED = "false";
    process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
    process.env.LIVE_PAYMENTS_ENABLED = "false";

    resetServerEnvCacheForTests();
    resetAuthCacheForTests();
    clearTestMailbox();

    migratorDb = createManagedPrismaClient(testDirectUrl, { max: 2 });
    singleConnAppDb = createManagedPrismaClient(testDbUrl, { max: 1 });

    superAdminEmail = syntheticEmail("super.admin");
    complianceEmail = syntheticEmail("compliance.admin");
    orgOwnerAEmail = syntheticEmail("owner.a");
    orgOwnerBEmail = syntheticEmail("owner.b");

    const superUser = await registerVerifiedUser(superAdminEmail, "Super Admin");
    const compUser = await registerVerifiedUser(
      complianceEmail,
      "Compliance Admin",
    );
    const ownerA = await registerVerifiedUser(orgOwnerAEmail, "Owner Alpha");
    const ownerB = await registerVerifiedUser(orgOwnerBEmail, "Owner Beta");

    superAdminId = superUser.id;
    complianceId = compUser.id;
    orgOwnerAId = ownerA.id;
    orgOwnerBId = ownerB.id;

    // Seed ONE initial SUPER_ADMIN via migrator/bootstrap equivalent
    await migratorDb.prisma.user.update({
      where: { id: superAdminId },
      data: { platformRole: "SUPER_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: superAdminId,
        role: "SUPER_ADMIN",
        reason: "Synthetic STEP 05 bootstrap admin",
      },
    });

    // Sign in Owner A & B (Owner A enrolls MFA for ownership transfer test later)
    orgOwnerACookies = (await enrollAndVerifyMfaSession(orgOwnerAEmail)).cookies;
    orgOwnerBCookies = (await signIn(orgOwnerBEmail)).cookies;

    // Seed Compliance Admin WITHOUT MFA first to verify MFA enforcement (#23)
    await migratorDb.prisma.user.update({
      where: { id: complianceId },
      data: { platformRole: "COMPLIANCE_ADMIN", mfaEnforced: true },
    });
    await migratorDb.prisma.platformRoleAssignment.create({
      data: {
        userId: complianceId,
        role: "COMPLIANCE_ADMIN",
        grantedByUserId: superAdminId,
        reason: "Synthetic compliance officer",
      },
    });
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
      await singleConnAppDb.disconnect();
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

  it("1-6, 12, 23: enforces platform role authz, anti-escalation, MFA requirement, atomic concurrent onboarding approval & self-approval block", async () => {
    // 2. Public registration privilege escalation rejected strictly (400 + zero user created)
    const escalatedEmail = syntheticEmail("escalate.reg");
    const regEscalated = await registerRoute(
      makeReq("/api/auth/register", "POST", {
        intent: "DOCTOR",
        name: "Escalation Attacker",
        email: escalatedEmail,
        password: TEST_PASS,
        preferredLocale: "EN_BD",
        isAdultConfirmed: true,
        platformRole: "SUPER_ADMIN",
        doctorVerificationStatus: "VERIFIED",
      }),
    );
    expect(regEscalated.status).toBe(400);
    const createdEsc = await migratorDb.prisma.user.findUnique({
      where: { email: escalatedEmail },
    });
    expect(createdEsc).toBeNull();

    // 1. Unauthorized platform role assignment by regular user
    const unauthAssign = await assignPlatformRoleRoute(
      makeReq(
        "/api/admin/roles",
        "POST",
        {
          targetUserId: orgOwnerBId,
          role: "SUPER_ADMIN",
          reason: "Escalation",
        },
        orgOwnerBCookies,
      ),
    );
    expect(unauthAssign.status).toBe(403);

    // 23. Privileged MFA enforcement: Compliance Admin WITHOUT session MFA denied 403
    const noMfaCompLogin = await signIn(complianceEmail);
    const blockedNoMfa = await adminOrgsQueueRoute(
      makeReq("/api/admin/organizations", "GET", undefined, noMfaCompLogin.cookies),
    );
    expect(blockedNoMfa.status).toBe(403);

    // Enroll MFA for Super Admin & Compliance Admin
    superAdminCookies = (await enrollAndVerifyMfaSession(superAdminEmail))
      .cookies;
    complianceCookies = (await enrollAndVerifyMfaSession(complianceEmail))
      .cookies;

    // 1b. Self-escalation denied even for MFA-verified SUPER_ADMIN
    const selfAssign = await assignPlatformRoleRoute(
      makeReq(
        "/api/admin/roles",
        "POST",
        {
          targetUserId: superAdminId,
          role: "FINANCE_ADMIN",
          reason: "Self escalation check",
        },
        superAdminCookies,
      ),
    );
    expect(selfAssign.status).toBe(403);

    // Authorized assignment of FINANCE_ADMIN to another verified user works
    const assignFinance = await assignPlatformRoleRoute(
      makeReq(
        "/api/admin/roles",
        "POST",
        {
          targetUserId: complianceId,
          role: "FINANCE_ADMIN",
          reason: "Authorized secondary finance duties",
        },
        superAdminCookies,
      ),
    );
    expect(assignFinance.status).toBe(200);

    // Submit Organization A & Organization B applications
    const submitARes = await submitOrgOnboardingRoute(
      makeReq(
        "/api/organization/onboarding",
        "POST",
        {
          organizationName: `Dhaka Clinic Alpha ${RUN_ID}`,
          legalBusinessName: `Dhaka Clinic Alpha Ltd ${RUN_ID}`,
          organizationType: "CLINIC",
          registrationNumber: `DGHS-${RUN_ID}-A`,
          licensingAuthority: "DGHS",
          businessAddress: "Road 12, Dhanmondi, Dhaka",
          contactEmail: orgOwnerAEmail,
          contactPhone: "+8801700000001",
          representativeName: "Owner Alpha",
          representativeTitle: "Managing Director",
        },
        orgOwnerACookies,
      ),
    );
    expect(submitARes.status).toBe(201);
    const reqAId = (
      (await submitARes.json()) as { application: { id: string } }
    ).application.id;

    const submitBRes = await submitOrgOnboardingRoute(
      makeReq(
        "/api/organization/onboarding",
        "POST",
        {
          organizationName: `Chattogram Diagnostics ${RUN_ID}`,
          legalBusinessName: `Chattogram Diagnostics Ltd ${RUN_ID}`,
          organizationType: "DIAGNOSTIC_CENTER",
          registrationNumber: `DGHS-${RUN_ID}-B`,
          licensingAuthority: "DGHS",
          businessAddress: "GEC Circle, Chattogram",
          contactEmail: orgOwnerBEmail,
          contactPhone: "+8801700000002",
          representativeName: "Owner Beta",
          representativeTitle: "Director",
        },
        orgOwnerBCookies,
      ),
    );
    expect(submitBRes.status).toBe(201);
    const reqBId = (
      (await submitBRes.json()) as { application: { id: string } }
    ).application.id;

    // 3 & 12. Forged actor/role headers + unauthorized user cannot approve org A
    const forgedApprove = await reviewOrgRoute(
      makeReq(
        `/api/admin/organizations/${reqAId}/review`,
        "POST",
        { action: "APPROVE" },
        orgOwnerBCookies,
        {
          "x-user-id": complianceId,
          "x-platform-role": "SUPER_ADMIN",
          "x-actor-scope": "PLATFORM_ADMIN",
        },
      ),
      { params: Promise.resolve({ id: reqAId }) },
    );
    expect(forgedApprove.status).toBe(403);

    // 5. Organization self-approval prevention: Compliance Admin submits an org and attempts self-approval
    const compSelfSubmit = await submitOrgOnboardingRoute(
      makeReq(
        "/api/organization/onboarding",
        "POST",
        {
          organizationName: `SelfApprove Org ${RUN_ID}`,
          legalBusinessName: `SelfApprove Org Ltd ${RUN_ID}`,
          organizationType: "MEDICAL_PRACTICE",
          registrationNumber: `DGHS-${RUN_ID}-SELF`,
          licensingAuthority: "DGHS",
          businessAddress: "Banani, Dhaka",
          contactEmail: complianceEmail,
          contactPhone: "+8801700000099",
          representativeName: "Compliance Admin",
          representativeTitle: "Director",
        },
        complianceCookies,
      ),
    );
    expect(compSelfSubmit.status).toBe(201);
    const selfReqId = (
      (await compSelfSubmit.json()) as { application: { id: string } }
    ).application.id;

    const selfApproveAttempt = await reviewOrgRoute(
      makeReq(
        `/api/admin/organizations/${selfReqId}/review`,
        "POST",
        { action: "APPROVE" },
        complianceCookies,
      ),
      { params: Promise.resolve({ id: selfReqId }) },
    );
    expect(selfApproveAttempt.status).toBe(403);

    // 4 & 6. Concurrent organization approvals on Request A: EXACTLY ONE succeeds
    const [r1, r2] = await Promise.all([
      reviewOrgRoute(
        makeReq(
          `/api/admin/organizations/${reqAId}/review`,
          "POST",
          { action: "APPROVE", slug: `alpha-${RUN_ID}` },
          complianceCookies,
        ),
        { params: Promise.resolve({ id: reqAId }) },
      ),
      reviewOrgRoute(
        makeReq(
          `/api/admin/organizations/${reqAId}/review`,
          "POST",
          { action: "APPROVE", slug: `alpha-${RUN_ID}` },
          superAdminCookies,
        ),
        { params: Promise.resolve({ id: reqAId }) },
      ),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const winnerBody = (
      r1.status === 200 ? await r1.json() : await r2.json()
    ) as {
      organization: { id: string; tenantWorkspaceId: string };
      primaryBranch: { id: string };
    };
    orgAId = winnerBody.organization.id;
    orgATenantId = winnerBody.organization.tenantWorkspaceId;
    orgAMainBranchId = winnerBody.primaryBranch.id;
    createdOrgIds.push(orgAId);

    // Approve Org B cleanly
    const approveB = await reviewOrgRoute(
      makeReq(
        `/api/admin/organizations/${reqBId}/review`,
        "POST",
        { action: "APPROVE", slug: `beta-${RUN_ID}` },
        complianceCookies,
      ),
      { params: Promise.resolve({ id: reqBId }) },
    );
    expect(approveB.status).toBe(200);
    const approveBJson = (await approveB.json()) as {
      organization: { id: string; tenantWorkspaceId: string };
    };
    orgBId = approveBJson.organization.id;
    orgBTenantId = approveBJson.organization.tenantWorkspaceId;
    createdOrgIds.push(orgBId);
  });

  it("7-11, 27-29: enforces cross-tenant FORCE RLS isolation, forged org ID blocking, workspace switching, missing-context denial, pool hygiene & immutable verification logs", async () => {
    // 10. Unauthorized workspace switch: Owner A cannot switch to Org B
    const unauthSwitch = await switchWorkspaceRoute(
      makeReq(
        "/api/account/workspaces",
        "POST",
        { organizationId: orgBId },
        orgOwnerACookies,
      ),
    );
    expect(unauthSwitch.status).toBe(403);

    // Owner A switches legitimately to Org A; Owner B switches to Org B
    const switchA = await switchWorkspaceRoute(
      makeReq(
        "/api/account/workspaces",
        "POST",
        { organizationId: orgAId },
        orgOwnerACookies,
      ),
    );
    expect(switchA.status).toBe(200);

    // Seed catalog and activate ENTERPRISE_BUSINESS trial for Org A so STEP 06C
    // persistent capacity enforcement allows multi-branch & staff invitations
    await seedSubscriptionCatalog({
      prisma: getPrismaClient(),
      requestId: `seed-rbac-${RUN_ID}`,
    });
    const ownerAActor = await resolveAuthenticatedActor(
      new Headers({ cookie: orgOwnerACookies }),
    );
    await startTrialSubscription({
      actor: ownerAActor!,
      input: {
        category: "ENTERPRISE",
        organizationId: orgAId,
        planCode: "ENTERPRISE_BUSINESS",
        billingInterval: "MONTHLY",
      },
      requestId: `rbac-ent-trial-${RUN_ID}`,
      prisma: getPrismaClient(),
    });

    const switchB = await switchWorkspaceRoute(
      makeReq(
        "/api/account/workspaces",
        "POST",
        { organizationId: orgBId },
        orgOwnerBCookies,
      ),
    );
    expect(switchB.status).toBe(200);

    // Seed Org B settings & branch
    const putSettingB = await putOrgSettingsRoute(
      makeReq(
        "/api/organization/settings",
        "PUT",
        { settingKey: "billing.taxId", settingValue: { tin: "BETA-ONLY" } },
        orgOwnerBCookies,
      ),
    );
    expect(putSettingB.status).toBe(200);

    const branchACreate = await createBranchRoute(
      makeReq(
        "/api/organization/branches",
        "POST",
        { code: "NORTH", name: "Dhaka North Branch" },
        orgOwnerACookies,
      ),
    );
    expect(branchACreate.status).toBe(201);
    orgASecondBranchId = (
      (await branchACreate.json()) as { branch: { id: string } }
    ).branch.id;

    // 11 & 7-9. Owner A spoofs `?organizationId=${orgBId}` and headers on API routes -> ALWAYS 403
    const crossRead = await getOrgSettingsRoute(
      makeReq(
        `/api/organization/settings?organizationId=${orgBId}`,
        "GET",
        undefined,
        orgOwnerACookies,
        { "x-organization-id": orgBId },
      ),
    );
    expect(crossRead.status).toBe(403);

    const crossMembers = await listMembersRoute(
      makeReq(
        `/api/organization/members?organizationId=${orgBId}`,
        "GET",
        undefined,
        orgOwnerACookies,
      ),
    );
    expect(crossMembers.status).toBe(403);

    // 7, 8, 9, 27, 28 at PostgreSQL FORCE RLS layer using medisphere_test_app (max: 1 pool)
    // Missing tenant context sees 0 rows across all org tables
    expect(await singleConnAppDb.prisma.organizationSetting.findMany()).toEqual(
      [],
    );
    expect(await singleConnAppDb.prisma.organizationBranch.findMany()).toEqual(
      [],
    );
    expect(await singleConnAppDb.prisma.organizationMember.findMany()).toEqual(
      [],
    );
    await expect(
      singleConnAppDb.prisma.organizationBranch.create({
        data: {
          organizationId: orgAId,
          tenantId: orgATenantId,
          code: "UNAUTH",
          name: "Unauthorized",
        },
      }),
    ).rejects.toThrow();

    // Org A transaction sees ONLY Org A branches & members, NEVER Org B, and cannot INSERT into Org B
    const txAVisible = await withTenantTransaction(
      singleConnAppDb.prisma,
      {
        actorUserId: orgOwnerAId,
        organizationId: orgATenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `rls-org-a-${RUN_ID}`,
      },
      async (tx) => ({
        branches: await tx.organizationBranch.findMany(),
        members: await tx.organizationMember.findMany(),
        settings: await tx.organizationSetting.findMany(),
      }),
    );
    expect(txAVisible.branches.every((b) => b.tenantId === orgATenantId)).toBe(
      true,
    );
    expect(txAVisible.members.every((m) => m.tenantId === orgATenantId)).toBe(
      true,
    );
    expect(
      txAVisible.settings.some((s) => s.settingKey === "billing.taxId"),
    ).toBe(false);

    await expect(
      withTenantTransaction(
        singleConnAppDb.prisma,
        {
          actorUserId: orgOwnerAId,
          organizationId: orgATenantId,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `rls-forge-b-${RUN_ID}`,
        },
        async (tx) =>
          tx.organizationBranch.create({
            data: {
              organizationId: orgBId,
              tenantId: orgBTenantId,
              code: "FORGED",
              name: "Forged Branch",
            },
          }),
      ),
    ).rejects.toThrow();

    // Rollback + pooled connection reuse hygiene (max: 1 pool)
    await expect(
      withTenantTransaction(
        singleConnAppDb.prisma,
        {
          actorUserId: orgOwnerAId,
          organizationId: orgATenantId,
          actorScope: "ORGANIZATION_MEMBER",
          requestId: `rls-rollback-${RUN_ID}`,
        },
        async (tx) => {
          await tx.organizationBranch.create({
            data: {
              organizationId: orgAId,
              tenantId: orgATenantId,
              code: "ROLLBACK_TEST",
              name: "Should Rollback",
            },
          });
          throw new Error("Force rollback");
        },
      ),
    ).rejects.toThrow("Force rollback");

    expect(await singleConnAppDb.prisma.organizationBranch.findMany()).toEqual(
      [],
    );

    // 29. Immutability protection on verification event logs & audit_events
    await expect(
      migratorDb.prisma.$executeRaw`UPDATE public.organization_verification_events SET action = 'TAMPERED'`,
    ).rejects.toThrow();
    await expect(
      migratorDb.prisma.$executeRaw`DELETE FROM public.organization_verification_events`,
    ).rejects.toThrow();
  });

  it("13-22: enforces invitation security, branch restriction, hierarchy & reserved role rules, final owner preservation, ownership transfer, revocation & org suspension", async () => {
    const staffEmail = syntheticEmail("branch.manager");
    const staffUser = await registerVerifiedUser(staffEmail, "Branch Manager");
    const wrongEmail = syntheticEmail("wrong.recipient");
    await registerVerifiedUser(wrongEmail, "Wrong Recipient");

    const { cookies: wrongCookies } = await signIn(wrongEmail);
    const staffMfa = await enrollAndVerifyMfaSession(staffEmail);
    const staffCookies = staffMfa.cookies;

    // 17. Reject reserved future roles (`PHARMACIST`) and `ORG_OWNER` via invite
    const reservedInvite = await createInviteRoute(
      makeReq(
        "/api/organization/invitations",
        "POST",
        { email: staffEmail, role: "PHARMACIST" },
        orgOwnerACookies,
      ),
    );
    expect(reservedInvite.status).toBe(403);

    // 13. Expiry check: invite created then manually expired -> accept fails
    clearTestMailbox();
    const expiredTargetEmail = syntheticEmail("expired.invite");
    await registerVerifiedUser(expiredTargetEmail, "Expired User");
    const { cookies: expiredCookies } = await signIn(expiredTargetEmail);

    const expInvRes = await createInviteRoute(
      makeReq(
        "/api/organization/invitations",
        "POST",
        { email: expiredTargetEmail, role: "RECEPTIONIST" },
        orgOwnerACookies,
      ),
    );
    expect(expInvRes.status).toBe(201);
    const expInvId = (
      (await expInvRes.json()) as { invitation: { id: string } }
    ).invitation.id;
    const expToken = getTestMailboxMessages(expiredTargetEmail).find(
      (m) => m.kind === "ORGANIZATION_INVITATION",
    )?.testMeta?.token;
    expect(expToken).toBeTruthy();

    await withTenantTransaction(
      singleConnAppDb.prisma,
      {
        actorUserId: orgOwnerAId,
        organizationId: orgATenantId,
        actorScope: "ORGANIZATION_MEMBER",
        requestId: `expire-invite-${RUN_ID}`,
      },
      async (tx) =>
        tx.organizationInvitation.update({
          where: { id: expInvId },
          data: { expiresAt: new Date(Date.now() - 60_000) },
        }),
    );
    const expAccept = await acceptInviteRoute(
      makeReq(
        "/api/organization/invitations/accept",
        "POST",
        { token: expToken },
        expiredCookies,
      ),
    );
    expect(expAccept.status).toBe(403);

    // Invite staffUser scoped strictly to orgAMainBranchId as CLINIC_MANAGER
    clearTestMailbox();
    const validInvRes = await createInviteRoute(
      makeReq(
        "/api/organization/invitations",
        "POST",
        {
          email: staffEmail,
          role: "CLINIC_MANAGER",
          assignedBranchId: orgAMainBranchId,
        },
        orgOwnerACookies,
      ),
    );
    expect(validInvRes.status).toBe(201);
    const validInvJson = (await validInvRes.json()) as {
      invitation: Record<string, unknown>;
    };
    // Never expose raw token in API response
    expect(validInvJson.invitation.token).toBeUndefined();
    expect(validInvJson.invitation.tokenHash).toBeUndefined();

    const validToken = getTestMailboxMessages(staffEmail).find(
      (m) => m.kind === "ORGANIZATION_INVITATION",
    )?.testMeta?.token;
    expect(validToken).toBeTruthy();

    // 15. Email mismatch: different verified user tries to accept -> 403
    const mismatchAccept = await acceptInviteRoute(
      makeReq(
        "/api/organization/invitations/accept",
        "POST",
        { token: validToken },
        wrongCookies,
      ),
    );
    expect(mismatchAccept.status).toBe(403);

    // 16. Concurrent invitation acceptance race (`Promise.all`) -> 1 succeeds (200), 1 rejected (403 or 409)
    const [acc1, acc2] = await Promise.all([
      acceptInviteRoute(
        makeReq(
          "/api/organization/invitations/accept",
          "POST",
          { token: validToken },
          staffCookies,
        ),
      ),
      acceptInviteRoute(
        makeReq(
          "/api/organization/invitations/accept",
          "POST",
          { token: validToken },
          staffCookies,
        ),
      ),
    ]);
    const sortedAcc = [acc1.status, acc2.status].sort();
    expect(sortedAcc[0]).toBe(200);
    expect([403, 409]).toContain(sortedAcc[1]);

    // 14. Token replay after acceptance -> 403
    const replayAccept = await acceptInviteRoute(
      makeReq(
        "/api/organization/invitations/accept",
        "POST",
        { token: validToken },
        staffCookies,
      ),
    );
    expect(replayAccept.status).toBe(403);

    // Switch staffUser into Org A
    const staffSwitch = await switchWorkspaceRoute(
      makeReq(
        "/api/account/workspaces",
        "POST",
        { organizationId: orgAId },
        staffCookies,
      ),
    );
    expect(staffSwitch.status).toBe(200);

    // 22. Branch-level restriction: staffUser is pinned to orgAMainBranchId -> cannot edit orgASecondBranchId or switch to it
    const crossBranchUpdate = await updateBranchRoute(
      makeReq(
        `/api/organization/branches/${orgASecondBranchId}`,
        "PATCH",
        { name: "Tampered Branch 2" },
        staffCookies,
      ),
      { params: Promise.resolve({ branchId: orgASecondBranchId }) },
    );
    expect(crossBranchUpdate.status).toBe(403);

    const crossBranchSwitch = await switchWorkspaceRoute(
      makeReq(
        "/api/account/workspaces",
        "POST",
        { organizationId: orgAId, branchId: orgASecondBranchId },
        staffCookies,
      ),
    );
    expect(crossBranchSwitch.status).toBe(403);

    // 17. Escalation denial: CLINIC_MANAGER cannot invite ORG_ADMIN
    const escalateInvite = await createInviteRoute(
      makeReq(
        "/api/organization/invitations",
        "POST",
        { email: wrongEmail, role: "ORG_ADMIN" },
        staffCookies,
      ),
    );
    expect(escalateInvite.status).toBe(403);

    // Find Owner A & staff member records
    const membersListRes = await listMembersRoute(
      makeReq("/api/organization/members", "GET", undefined, orgOwnerACookies),
    );
    expect(membersListRes.status).toBe(200);
    const membersBody = (await membersListRes.json()) as {
      members: Array<{ id: string; userId: string; role: string }>;
    };
    const ownerAMember = membersBody.members.find(
      (m) => m.userId === orgOwnerAId,
    )!;
    const staffMember = membersBody.members.find(
      (m) => m.userId === staffUser.id,
    )!;

    // 18. Final owner removal / self-modification prevention
    const removeOwner = await deleteMemberRoute(
      makeReq(
        `/api/organization/members/${ownerAMember.id}`,
        "DELETE",
        undefined,
        orgOwnerACookies,
      ),
      { params: Promise.resolve({ memberId: ownerAMember.id }) },
    );
    expect(removeOwner.status).toBe(403);

    // Generic PATCH trying to set ORG_OWNER directly fails
    const directOwnerPromote = await patchMemberRoute(
      makeReq(
        `/api/organization/members/${staffMember.id}`,
        "PATCH",
        { role: "ORG_OWNER" },
        orgOwnerACookies,
      ),
      { params: Promise.resolve({ memberId: staffMember.id }) },
    );
    expect(directOwnerPromote.status).toBe(403);

    // 19. Secure MFA ownership transfer: Owner A -> staffUser, then back or verify staffUser is now ORG_OWNER and Owner A is ORG_ADMIN
    const transferRes = await transferOwnershipRoute(
      makeReq(
        "/api/organization/members/transfer-ownership",
        "POST",
        { targetMemberId: staffMember.id },
        orgOwnerACookies,
      ),
    );
    expect(transferRes.status).toBe(200);

    // Now staffUser is ORG_OWNER and previous owner (orgOwnerA) is ORG_ADMIN; staffUser removes wrong/suspended or removes orgOwnerA to test revocation
    // First remove orgOwnerA (since orgOwnerA is now ORG_ADMIN, new ORG_OWNER staffUser can remove them!)
    const removeOldOwner = await deleteMemberRoute(
      makeReq(
        `/api/organization/members/${ownerAMember.id}`,
        "DELETE",
        undefined,
        staffCookies,
      ),
      { params: Promise.resolve({ memberId: ownerAMember.id }) },
    );
    expect(removeOldOwner.status).toBe(200);

    // 20. Stale session access immediately denied after membership removal
    const staleAccess = await listBranchesRoute(
      makeReq("/api/organization/branches", "GET", undefined, orgOwnerACookies),
    );
    expect(staleAccess.status).toBe(403);

    // 21. Organization suspension immediately denies active members (`staffUser`)
    const suspendOrg = await orgLifecycleStatusRoute(
      makeReq(
        `/api/admin/organizations/${orgAId}/status`,
        "POST",
        { action: "SUSPEND", reason: "Compliance audit hold" },
        complianceCookies,
      ),
      { params: Promise.resolve({ id: orgAId }) },
    );
    expect(suspendOrg.status).toBe(200);

    const suspendedMemberAccess = await listBranchesRoute(
      makeReq("/api/organization/branches", "GET", undefined, staffCookies),
    );
    expect(suspendedMemberAccess.status).toBe(403);
  });

  it("24-26, 29b: enforces doctor BMDC verification authorization, self-approval prevention, audit log access, and clinical safety isolation", async () => {
    const doctorEmail = syntheticEmail("bmdc.doctor");
    await registerVerifiedUser(doctorEmail, "Dr. Synthetic BMDC");
    const docMfa = await enrollAndVerifyMfaSession(doctorEmail);

    // Submit BMDC application -> enters PENDING_REVIEW (never VERIFIED)
    const docSubmit = await doctorApplicationRoute(
      makeReq(
        "/api/doctor/application",
        "POST",
        {
          bmdcRegistrationNumber: `A-${RUN_ID}-101`,
          registrationAuthority: "BMDC",
          specialty: "Internal Medicine",
          qualifications: ["MBBS (Dhaka)", "FCPS (Medicine)"],
          practiceAddress: "Green Road, Dhaka",
        },
        docMfa.cookies,
      ),
    );
    expect(docSubmit.status).toBe(200);
    const docAppId = (
      (await docSubmit.json()) as {
        application: { id: string; verificationStatus: string };
      }
    ).application.id;

    // 24. Unauthorized user cannot access doctor review queue or approve doctor
    const nonAdminQueue = await adminDoctorsQueueRoute(
      makeReq("/api/admin/doctors", "GET", undefined, docMfa.cookies),
    );
    expect(nonAdminQueue.status).toBe(403);

    const nonAdminVerify = await reviewDoctorRoute(
      makeReq(
        `/api/admin/doctors/${docAppId}/review`,
        "POST",
        { action: "APPROVE" },
        orgOwnerBCookies,
      ),
      { params: Promise.resolve({ applicationId: docAppId }) },
    );
    expect(nonAdminVerify.status).toBe(403);

    // 25. Self-approval prevention: Compliance Admin submits own doctor application and cannot approve it
    const compDocSubmit = await doctorApplicationRoute(
      makeReq(
        "/api/doctor/application",
        "POST",
        {
          bmdcRegistrationNumber: `A-${RUN_ID}-SELF`,
          registrationAuthority: "BMDC",
          specialty: "Cardiology",
          qualifications: ["MBBS"],
          practiceAddress: "Gulshan, Dhaka",
        },
        complianceCookies,
      ),
    );
    expect(compDocSubmit.status).toBe(200);
    const compDocId = (
      (await compDocSubmit.json()) as { application: { id: string } }
    ).application.id;

    const compSelfVerify = await reviewDoctorRoute(
      makeReq(
        `/api/admin/doctors/${compDocId}/review`,
        "POST",
        { action: "APPROVE" },
        complianceCookies,
      ),
      { params: Promise.resolve({ applicationId: compDocId }) },
    );
    expect(compSelfVerify.status).toBe(403);

    // 26a. Before verification, clinical privilege gate returns 403 FORBIDDEN
    const preVerifyClinical = await clinicalPrivilegeCheckRoute(
      makeReq("/api/clinical/privilege-check", "GET", undefined, docMfa.cookies),
    );
    expect(preVerifyClinical.status).toBe(403);

    // Authorized MFA Compliance Admin verifies synthetic BMDC application
    const approveDoc = await reviewDoctorRoute(
      makeReq(
        `/api/admin/doctors/${docAppId}/review`,
        "POST",
        {
          action: "APPROVE",
          evidenceSummary: "Verified synthetic BMDC record",
        },
        complianceCookies,
      ),
      { params: Promise.resolve({ applicationId: docAppId }) },
    );
    expect(approveDoc.status).toBe(200);

    // 26b. Even after VERIFIED status, LIVE_MEDICAL_SERVICES_ENABLED=false returns 503 FEATURE_DISABLED
    const postVerifyClinical = await clinicalPrivilegeCheckRoute(
      makeReq("/api/clinical/privilege-check", "GET", undefined, docMfa.cookies),
    );
    expect(postVerifyClinical.status).toBe(503);

    // Security audit endpoint works ONLY for authorized MFA admins
    const auditRes = await adminSecurityRoute(
      makeReq("/api/admin/security", "GET", undefined, complianceCookies),
    );
    expect(auditRes.status).toBe(200);

    // 29b. doctor_verification_events is strictly append-only (UPDATE/DELETE rejected)
    await expect(
      migratorDb.prisma.$executeRaw`UPDATE public.doctor_verification_events SET action = 'TAMPERED'`,
    ).rejects.toThrow();
    await expect(
      migratorDb.prisma.$executeRaw`DELETE FROM public.doctor_verification_events`,
    ).rejects.toThrow();
  });
});

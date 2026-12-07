import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GET as getProfile,
  PATCH as patchProfile,
} from "@/app/api/account/profile/route";
import { POST as changePassword } from "@/app/api/account/security/change-password/route";
import { POST as disableMfa } from "@/app/api/account/security/mfa/disable/route";
import { GET as getSecurity } from "@/app/api/account/security/route";
import { DELETE as revokeSessionById } from "@/app/api/account/sessions/[sessionId]/route";
import { POST as revokeOtherSessions } from "@/app/api/account/sessions/revoke-others/route";
import { GET as listSessions } from "@/app/api/account/sessions/route";
import { GET as adminSecurityCheck } from "@/app/api/admin/security-check/route";
import {
  GET as betterAuthGet,
  POST as betterAuthPost,
} from "@/app/api/auth/[...all]/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as resendVerification } from "@/app/api/auth/resend-verification/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { GET as clinicalPrivilegeCheck } from "@/app/api/clinical/privilege-check/route";
import { resetAuthCacheForTests } from "@/modules/auth";
import { resetServerEnvCacheForTests } from "@/platform/config/env";
import {
  disconnectRuntimePrismaForTests,
  getPrismaClient,
} from "@/platform/db/prisma";
import { clearTestMailbox, getTestMailboxMessages } from "@/platform/email";

const testEnvPath = path.resolve(process.cwd(), ".env.test.local");
if (fs.existsSync(testEnvPath)) {
  dotenv.config({ path: testEnvPath, override: false });
}

const ORIGIN = "http://localhost:3000";
const RUN_ID = crypto.randomBytes(4).toString("hex");
const TEST_PASSWORD = `MediSphere#${RUN_ID}9A`;
const NEW_PASSWORD = `MediSphereNew#${RUN_ID}8Z`;

const ORIGINAL_ENV = { ...process.env };
const createdUserEmails: string[] = [];

function syntheticEmail(prefix: string): string {
  const email = `${prefix}.${RUN_ID}@synthetic.medisphere.test`;
  createdUserEmails.push(email);
  return email;
}

/**
 * Pure RFC 4648 Base32 decoder + RFC 6238 TOTP generator for automated MFA tests.
 */
function generateTotpCode(base32Secret: string, timestampMs = Date.now()): string {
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
  const key = Buffer.from(bytes);
  const counter = BigInt(Math.floor(timestampMs / 1000 / 30));
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter, 0);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  return (binary % 1_000_000).toString().padStart(6, "0");
}

function extractCookieJar(res: Response, existing = ""): string {
  const map = new Map<string, string>();
  for (const part of existing.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      map.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
    }
  }

  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [];
  for (const raw of setCookies) {
    const first = raw.split(";")[0]?.trim() ?? "";
    const eq = first.indexOf("=");
    if (eq > 0) {
      const name = first.slice(0, eq);
      const val = first.slice(eq + 1);
      if (val === "") {
        map.delete(name);
      } else {
        map.set(name, val);
      }
    }
  }

  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function jsonRequest(
  pathname: string,
  method: string,
  body?: unknown,
  cookieHeader?: string,
  extraHeaders?: Record<string, string>,
): NextRequest {
  const headers = new Headers({
    origin: ORIGIN,
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(cookieHeader ? { cookie: cookieHeader } : {}),
    ...(extraHeaders ?? {}),
  });

  return new NextRequest(`${ORIGIN}${pathname}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function registerAndVerifyPatient(email: string, name = "Synthetic Patient") {
  clearTestMailbox();
  const regRes = await registerRoute(
    jsonRequest("/api/auth/register", "POST", {
      intent: "PATIENT",
      name,
      email,
      password: TEST_PASSWORD,
      preferredLocale: "EN_BD",
      isAdultConfirmed: true,
    }),
  );
  expect(regRes.status).toBe(202);

  const emails = getTestMailboxMessages(email);
  const verifyMsg = emails.find((m) => m.kind === "EMAIL_VERIFICATION");
  expect(verifyMsg?.testMeta?.token).toBeTruthy();

  const token = verifyMsg!.testMeta!.token!;
  const verifyRes = await betterAuthGet(
    new NextRequest(
      `${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(token)}`,
      { headers: { origin: ORIGIN } },
    ),
  );
  expect(verifyRes.status).toBe(200);
  return { verificationToken: token };
}

async function signInAndGetCookies(
  email: string,
  password = TEST_PASSWORD,
): Promise<{ res: Response; cookies: string; json: Record<string, unknown> }> {
  const res = await loginRoute(
    jsonRequest("/api/auth/login", "POST", { email, password }),
  );
  const json = (await res.json()) as Record<string, unknown>;
  const cookies = extractCookieJar(res);
  return { res, cookies, json };
}

describe("STEP 04 Enterprise Authentication & Identity Security Suite (PostgreSQL 19)", () => {
  beforeAll(async () => {
    const testDbUrl = process.env.TEST_DATABASE_URL?.trim();
    if (!testDbUrl) {
      throw new Error(
        "Missing TEST_DATABASE_URL in .env.test.local. Provision local PostgreSQL first.",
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
    process.env.AUTH_SECRET = `test_auth_secret_${RUN_ID}_${crypto.randomBytes(16).toString("hex")}`;
    process.env.CLINICAL_AI_ENABLED = "false";
    process.env.LIVE_MEDICAL_SERVICES_ENABLED = "false";
    process.env.LIVE_PAYMENTS_ENABLED = "false";

    resetServerEnvCacheForTests();
    resetAuthCacheForTests();
    clearTestMailbox();
  });

  afterAll(async () => {
    try {
      const prisma = getPrismaClient();
      if (createdUserEmails.length > 0) {
        const users = await prisma.user.findMany({
          where: { email: { in: createdUserEmails } },
          select: { id: true },
        });
        const userIds = users.map((u) => u.id);
        if (userIds.length > 0) {
          await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
          await prisma.account.deleteMany({ where: { userId: { in: userIds } } });
          await prisma.twoFactor.deleteMany({ where: { userId: { in: userIds } } });
          // Deactivate synthetic test users (immutable security_events prevent hard delete)
          await prisma.user.updateMany({
            where: { id: { in: userIds } },
            data: { accountStatus: "DEACTIVATED" },
          });
        }
      }
      await prisma.authRateLimitBucket.deleteMany({});
      await prisma.rateLimit.deleteMany({});
    } finally {
      await disconnectRuntimePrismaForTests();
      resetAuthCacheForTests();
      for (const key of Object.keys(process.env)) {
        if (!(key in ORIGINAL_ENV)) {
          delete process.env[key];
        }
      }
      Object.assign(process.env, ORIGINAL_ENV);
      resetServerEnvCacheForTests();
    }
  });

  it("1-6: handles valid/invalid registration, duplicate anti-enumeration, scrypt hashing, email verification, and login", async () => {
    const email = syntheticEmail("patient.core");

    // 2. Invalid registration (weak password & child signup)
    const weakRes = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "PATIENT",
        name: "Weak Pass User",
        email,
        password: "short",
        isAdultConfirmed: true,
      }),
    );
    expect(weakRes.status).toBe(400);

    const childRes = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "PATIENT",
        name: "Minor User",
        email,
        password: TEST_PASSWORD,
        isAdultConfirmed: false,
      }),
    );
    expect(childRes.status).toBe(400);

    // 1. Valid registration
    clearTestMailbox();
    const regRes = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "PATIENT",
        name: "Synthetic Patient One",
        email,
        password: TEST_PASSWORD,
        preferredLocale: "BN_BD",
        isAdultConfirmed: true,
      }),
    );
    const regBodyText = await regRes.text();
    const regJson = JSON.parse(regBodyText) as { accepted: boolean; message: string };
    expect(regRes.status).toBe(202);
    expect(regJson.accepted).toBe(true);
    // Token/password must NEVER appear in API response
    expect(regBodyText).not.toContain(TEST_PASSWORD);

    // 3. Duplicate registration returns identical anti-enumeration 202 response
    const dupRes = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "PATIENT",
        name: "Duplicate Attempt",
        email: email.toUpperCase(),
        password: TEST_PASSWORD,
        isAdultConfirmed: true,
      }),
    );
    const dupJson = (await dupRes.json()) as { accepted: boolean; message: string };
    expect(dupRes.status).toBe(202);
    expect(dupJson.message).toBe(regJson.message);

    // 4. Password stored as audited scrypt hash (never plaintext)
    const prisma = getPrismaClient();
    const dbUser = await prisma.user.findUnique({
      where: { email },
      include: { accounts: true, profile: true },
    });
    expect(dbUser).not.toBeNull();
    expect(dbUser?.emailVerified).toBe(false);
    expect(dbUser?.platformRole).toBe("NONE");
    expect(dbUser?.profile?.preferredLocale).toBe("BN_BD");
    const credAccount = dbUser?.accounts.find((a) => a.providerId === "credential");
    expect(credAccount?.password).toBeTruthy();
    expect(credAccount?.password).not.toBe(TEST_PASSWORD);
    expect(credAccount?.password?.includes(":")).toBe(true);

    // 6. Email verification enforced BEFORE login succeeds
    const unverifiedLogin = await signInAndGetCookies(email);
    expect(unverifiedLogin.res.status).toBe(403);

    // Resend verification anti-enumeration (unknown email returns identical 202)
    const resendUnknown = await resendVerification(
      jsonRequest("/api/auth/resend-verification", "POST", {
        email: `nonexistent.${RUN_ID}@synthetic.medisphere.test`,
      }),
    );
    expect(resendUnknown.status).toBe(202);

    // Complete email verification using single-use token from isolated test mailbox
    const verifyMsg = getTestMailboxMessages(email).find(
      (m) => m.kind === "EMAIL_VERIFICATION",
    );
    expect(verifyMsg?.testMeta?.token).toBeTruthy();
    const verifyToken = verifyMsg!.testMeta!.token!;

    const verifyRes = await betterAuthGet(
      new NextRequest(
        `${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`,
        { headers: { origin: ORIGIN } },
      ),
    );
    expect(verifyRes.status).toBe(200);

    // 5. Incorrect login rejected; valid login succeeds with HttpOnly cookie
    const badLogin = await signInAndGetCookies(email, "WrongPass#9999");
    expect(badLogin.res.status).toBe(401);

    const goodLogin = await signInAndGetCookies(email, TEST_PASSWORD);
    expect(goodLogin.res.status).toBe(200);
    expect(goodLogin.json.authenticated).toBe(true);
    const setCookieHeaders = goodLogin.res.headers.getSetCookie().join("; ");
    expect(setCookieHeaders.toLowerCase()).toContain("httponly");
    expect(setCookieHeaders.toLowerCase()).toContain("samesite=lax");

    // Authenticated profile succeeds without leaking password hashes
    const profRes = await getProfile(
      jsonRequest("/api/account/profile", "GET", undefined, goodLogin.cookies),
    );
    const profText = await profRes.text();
    expect(profRes.status).toBe(200);
    expect(profText).not.toContain(credAccount!.password!);
  });

  it("7-9: enforces session listing, individual revocation, revoke-others, expired session rejection, and logout", async () => {
    const email = syntheticEmail("sessions.core");
    await registerAndVerifyPatient(email, "Session User");

    const device1 = await signInAndGetCookies(email);
    const device2 = await signInAndGetCookies(email);
    const device3 = await signInAndGetCookies(email);
    expect(device1.res.status).toBe(200);
    expect(device2.res.status).toBe(200);
    expect(device3.res.status).toBe(200);

    // List sessions (no raw token exposed)
    const listRes = await listSessions(
      jsonRequest("/api/account/sessions", "GET", undefined, device1.cookies),
    );
    const listBodyText = await listRes.text();
    const listJson = JSON.parse(listBodyText) as {
      sessions: Array<{ id: string; isCurrent: boolean }>;
    };
    expect(listRes.status).toBe(200);
    expect(listJson.sessions.length).toBe(3);
    expect(listBodyText).not.toContain("token");

    // Revoke one specific other session
    const otherSession = listJson.sessions.find((s) => !s.isCurrent)!;
    const revRes = await revokeSessionById(
      jsonRequest(
        `/api/account/sessions/${otherSession.id}`,
        "DELETE",
        undefined,
        device1.cookies,
      ),
      { params: Promise.resolve({ sessionId: otherSession.id }) },
    );
    expect(revRes.status).toBe(200);

    // Revoke all remaining other devices
    const revOthersRes = await revokeOtherSessions(
      jsonRequest(
        "/api/account/sessions/revoke-others",
        "POST",
        {},
        device1.cookies,
      ),
    );
    expect(revOthersRes.status).toBe(200);

    // Device 2 and Device 3 must be immediately rejected (no stale cookie cache)
    const dev2Check = await getProfile(
      jsonRequest("/api/account/profile", "GET", undefined, device2.cookies),
    );
    expect(dev2Check.status).toBe(401);
    const dev3Check = await getProfile(
      jsonRequest("/api/account/profile", "GET", undefined, device3.cookies),
    );
    expect(dev3Check.status).toBe(401);

    // 8. Expired session rejection
    const prisma = getPrismaClient();
    const currentSession = listJson.sessions.find((s) => s.isCurrent)!;
    await prisma.session.update({
      where: { id: currentSession.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredCheck = await getProfile(
      jsonRequest("/api/account/profile", "GET", undefined, device1.cookies),
    );
    expect(expiredCheck.status).toBe(401);

    // 9. Logout revokes session immediately
    const device4 = await signInAndGetCookies(email);
    expect(device4.res.status).toBe(200);
    const logoutRes = await betterAuthPost(
      jsonRequest("/api/auth/sign-out", "POST", {}, device4.cookies),
    );
    expect(logoutRes.status).toBe(200);

    const afterLogout = await getProfile(
      jsonRequest("/api/account/profile", "GET", undefined, device4.cookies),
    );
    expect(afterLogout.status).toBe(401);
  });

  it("10-11: enforces password reset anti-enumeration, single-use replay prevention, expiration, and session revocation", async () => {
    const email = syntheticEmail("reset.core");
    await registerAndVerifyPatient(email, "Reset User");

    const activeSession = await signInAndGetCookies(email);
    expect(activeSession.res.status).toBe(200);

    clearTestMailbox();
    // Anti-enumeration for nonexistent vs real account
    const fakeResetReq = await forgotPassword(
      jsonRequest("/api/auth/forgot-password", "POST", {
        email: `missing.${RUN_ID}@synthetic.medisphere.test`,
      }),
    );
    const realResetReq = await forgotPassword(
      jsonRequest("/api/auth/forgot-password", "POST", { email }),
    );
    expect(fakeResetReq.status).toBe(202);
    expect(realResetReq.status).toBe(202);

    const resetMsg = getTestMailboxMessages(email).find(
      (m) => m.kind === "PASSWORD_RESET",
    );
    expect(resetMsg?.testMeta?.token).toBeTruthy();
    const token = resetMsg!.testMeta!.token!;

    // Complete password reset
    const doReset = await resetPassword(
      jsonRequest("/api/auth/reset-password", "POST", {
        token,
        newPassword: NEW_PASSWORD,
      }),
    );
    expect(doReset.status).toBe(200);

    // 10. Replay prevention: reusing the spent reset token fails
    const replayReset = await resetPassword(
      jsonRequest("/api/auth/reset-password", "POST", {
        token,
        newPassword: `${NEW_PASSWORD}!`,
      }),
    );
    expect(replayReset.status).toBe(400);

    // 11. Prior session is immediately invalidated after password reset
    const staleSessionCheck = await getProfile(
      jsonRequest(
        "/api/account/profile",
        "GET",
        undefined,
        activeSession.cookies,
      ),
    );
    expect(staleSessionCheck.status).toBe(401);

    // Old password rejected, new password works
    const oldPwLogin = await signInAndGetCookies(email, TEST_PASSWORD);
    expect(oldPwLogin.res.status).toBe(401);

    const newPwLogin = await signInAndGetCookies(email, NEW_PASSWORD);
    expect(newPwLogin.res.status).toBe(200);

    // Expired reset token rejected
    clearTestMailbox();
    await forgotPassword(
      jsonRequest("/api/auth/forgot-password", "POST", { email }),
    );
    const secondResetMsg = getTestMailboxMessages(email).find(
      (m) => m.kind === "PASSWORD_RESET",
    );
    const expiringToken = secondResetMsg!.testMeta!.token!;
    const prisma = getPrismaClient();
    await prisma.verification.updateMany({
      where: { identifier: { contains: expiringToken } },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredReset = await resetPassword(
      jsonRequest("/api/auth/reset-password", "POST", {
        token: expiringToken,
        newPassword: TEST_PASSWORD,
      }),
    );
    expect(expiredReset.status).toBe(400);

    // Change password requires recent authentication
    const prismaUser = await prisma.user.findUnique({ where: { email } });
    await prisma.session.updateMany({
      where: { userId: prismaUser!.id },
      data: { createdAt: new Date(Date.now() - 20 * 60_000) },
    });
    const staleChangePw = await changePassword(
      jsonRequest(
        "/api/account/security/change-password",
        "POST",
        {
          currentPassword: NEW_PASSWORD,
          newPassword: TEST_PASSWORD,
          revokeOtherSessions: true,
        },
        newPwLogin.cookies,
      ),
    );
    expect(staleChangePw.status).toBe(403);
  });

  it("12-13: enforces TOTP MFA enrollment, verification, recovery codes, and prevents admin MFA bypass", async () => {
    const email = syntheticEmail("mfa.admin");
    await registerAndVerifyPatient(email, "MFA Operator");

    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({ where: { email } });

    // Simulate local operator promotion to PLATFORM_ADMIN with MFA enforced
    await prisma.user.update({
      where: { id: user!.id },
      data: { platformRole: "PLATFORM_ADMIN", mfaEnforced: true },
    });

    const initialLogin = await signInAndGetCookies(email);
    expect(initialLogin.res.status).toBe(200);

    // 13a. Admin without MFA enrolled MUST be denied 403
    const deniedNoMfa = await adminSecurityCheck(
      jsonRequest(
        "/api/admin/security-check",
        "GET",
        undefined,
        initialLogin.cookies,
      ),
    );
    expect(deniedNoMfa.status).toBe(403);

    // 12a. Begin TOTP MFA enrollment
    const enableRes = await betterAuthPost(
      jsonRequest(
        "/api/auth/two-factor/enable",
        "POST",
        { password: TEST_PASSWORD, issuer: "MediSphere" },
        initialLogin.cookies,
      ),
    );
    expect(enableRes.status).toBe(200);
    const enableJson = (await enableRes.json()) as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(enableJson.totpURI).toContain("otpauth://totp/");
    expect(enableJson.backupCodes.length).toBeGreaterThanOrEqual(8);

    const totpSecret = new URL(enableJson.totpURI).searchParams.get("secret")!;
    const validCode = generateTotpCode(totpSecret);

    // Verify TOTP to activate MFA on account & stamp session.mfaVerifiedAt
    const confirmTotpRes = await betterAuthPost(
      jsonRequest(
        "/api/auth/two-factor/verify-totp",
        "POST",
        { code: validCode },
        initialLogin.cookies,
      ),
    );
    expect(confirmTotpRes.status).toBe(200);

    // 12b. Fresh login now triggers 2FA challenge instead of granting immediate session
    const mfaChallengeLogin = await signInAndGetCookies(email);
    expect(mfaChallengeLogin.res.status).toBe(200);
    expect(mfaChallengeLogin.json.twoFactorRequired).toBe(true);
    expect(mfaChallengeLogin.json.authenticated).toBe(false);

    // Half-authenticated 2FA cookie cannot access protected profile or admin route
    const preMfaProfile = await getProfile(
      jsonRequest(
        "/api/account/profile",
        "GET",
        undefined,
        mfaChallengeLogin.cookies,
      ),
    );
    expect(preMfaProfile.status).toBe(401);

    // Complete 2FA sign-in with valid TOTP code
    const completeMfaRes = await betterAuthPost(
      jsonRequest(
        "/api/auth/two-factor/verify-totp",
        "POST",
        { code: generateTotpCode(totpSecret) },
        mfaChallengeLogin.cookies,
      ),
    );
    expect(completeMfaRes.status).toBe(200);
    const mfaSessionCookies = extractCookieJar(
      completeMfaRes,
      mfaChallengeLogin.cookies,
    );

    // Admin route NOW succeeds because MFA is both enrolled AND verified on this session
    const allowedAdmin = await adminSecurityCheck(
      jsonRequest(
        "/api/admin/security-check",
        "GET",
        undefined,
        mfaSessionCookies,
      ),
    );
    expect(allowedAdmin.status).toBe(200);

    // 13b. MFA bypass prevention: if session.mfaVerifiedAt is cleared (e.g., OAuth/direct session bypass),
    // privileged admin access is immediately denied 403!
    await prisma.session.updateMany({
      where: { userId: user!.id },
      data: { mfaVerifiedAt: null },
    });
    const bypassAttempt = await adminSecurityCheck(
      jsonRequest(
        "/api/admin/security-check",
        "GET",
        undefined,
        mfaSessionCookies,
      ),
    );
    expect(bypassAttempt.status).toBe(403);

    // Enforced-MFA admin cannot disable MFA
    await prisma.session.updateMany({
      where: { userId: user!.id },
      data: { mfaVerifiedAt: new Date() },
    });
    const disableEnforced = await disableMfa(
      jsonRequest(
        "/api/account/security/mfa/disable",
        "POST",
        { password: TEST_PASSWORD },
        mfaSessionCookies,
      ),
    );
    expect(disableEnforced.status).toBe(403);

    // Security summary does not leak TOTP secrets or backup codes
    const secRes = await getSecurity(
      jsonRequest(
        "/api/account/security",
        "GET",
        undefined,
        mfaSessionCookies,
      ),
    );
    const secText = await secRes.text();
    expect(secRes.status).toBe(200);
    expect(secText).not.toContain(totpSecret);
    expect(secText).not.toContain(enableJson.backupCodes[0]!);
  });

  it("14-20: enforces brute-force rate limiting, anti-escalation, unverified doctor isolation, suspension, auth enforcement, CSRF, and security_events immutability", async () => {
    const doctorEmail = syntheticEmail("doctor.app");
    const orgEmail = syntheticEmail("org.onboard");

    // 15. Unauthorized admin registration rejected on BOTH /api/auth/register and /api/auth/sign-up/email
    const adminReg1 = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "PATIENT",
        name: "Fake Admin",
        email: syntheticEmail("fake.admin"),
        password: TEST_PASSWORD,
        isAdultConfirmed: true,
        platformRole: "PLATFORM_ADMIN",
      }),
    );
    expect(adminReg1.status).toBe(400);

    const adminReg2 = await betterAuthPost(
      jsonRequest("/api/auth/sign-up/email", "POST", {
        name: "Fake Admin Direct",
        email: syntheticEmail("fake.admin2"),
        password: TEST_PASSWORD,
        platformRole: "PLATFORM_ADMIN",
      }),
    );
    expect(adminReg2.status).toBe(400);

    // 17. Doctor registration creates UNVERIFIED application (never clinical privilege)
    clearTestMailbox();
    const docReg = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "DOCTOR",
        name: "Dr. Synthetic Unverified",
        email: doctorEmail,
        password: TEST_PASSWORD,
        isAdultConfirmed: true,
        bmdcRegistrationNumber: "A-54321",
        specialty: "Cardiology",
      }),
    );
    expect(docReg.status).toBe(202);
    const docToken = getTestMailboxMessages(doctorEmail).find(
      (m) => m.kind === "EMAIL_VERIFICATION",
    )!.testMeta!.token!;
    await betterAuthGet(
      new NextRequest(
        `${ORIGIN}/api/auth/verify-email?token=${encodeURIComponent(docToken)}`,
        { headers: { origin: ORIGIN } },
      ),
    );

    const docLogin = await signInAndGetCookies(doctorEmail);
    expect(docLogin.res.status).toBe(200);

    // Unverified doctor is DENIED clinical privilege (403) and admin check (403)
    const clinicalRes = await clinicalPrivilegeCheck(
      jsonRequest(
        "/api/clinical/privilege-check",
        "GET",
        undefined,
        docLogin.cookies,
        // 16. Client-supplied escalation headers must be completely ignored
        {
          "x-user-role": "PLATFORM_ADMIN",
          "x-doctor-verified": "true",
          "x-organization-id": crypto.randomUUID(),
        },
      ),
    );
    expect(clinicalRes.status).toBe(403);

    const docAdminAttempt = await adminSecurityCheck(
      jsonRequest(
        "/api/admin/security-check",
        "GET",
        undefined,
        docLogin.cookies,
        { "x-user-role": "PLATFORM_ADMIN" },
      ),
    );
    expect(docAdminAttempt.status).toBe(403);

    // 16b. Client-supplied role escalation via PATCH /api/account/profile rejected 400
    const patchEscalation = await patchProfile(
      jsonRequest(
        "/api/account/profile",
        "PATCH",
        { name: "Dr. Legit", platformRole: "PLATFORM_ADMIN" },
        docLogin.cookies,
      ),
    );
    expect(patchEscalation.status).toBe(400);

    // Organization onboarding creates PENDING_VERIFICATION request
    const orgReg = await registerRoute(
      jsonRequest("/api/auth/register", "POST", {
        intent: "ORGANIZATION",
        name: "Org Applicant",
        email: orgEmail,
        password: TEST_PASSWORD,
        isAdultConfirmed: true,
        organizationName: "Synthetic Dhaka Medical",
        organizationType: "HOSPITAL",
      }),
    );
    expect(orgReg.status).toBe(202);
    const prisma = getPrismaClient();
    const orgReq = await prisma.organizationOnboardingRequest.findFirst({
      where: { applicant: { email: orgEmail } },
    });
    expect(orgReq?.status).toBe("PENDING_VERIFICATION");

    // 18. Suspended account access immediately rejected on active session AND new login
    await prisma.user.update({
      where: { email: doctorEmail },
      data: {
        accountStatus: "SUSPENDED",
        suspendedAt: new Date(),
        suspendedReason: "Synthetic security suspension test",
      },
    });
    const suspendedProfile = await getProfile(
      jsonRequest("/api/account/profile", "GET", undefined, docLogin.cookies),
    );
    expect(suspendedProfile.status).toBe(403);
    const suspendedLogin = await signInAndGetCookies(doctorEmail);
    expect(suspendedLogin.res.status).toBe(403);

    // 19. Protected APIs reject unauthenticated requests with 401
    expect(
      (await getProfile(jsonRequest("/api/account/profile", "GET"))).status,
    ).toBe(401);
    expect(
      (await listSessions(jsonRequest("/api/account/sessions", "GET"))).status,
    ).toBe(401);
    expect(
      (await getSecurity(jsonRequest("/api/account/security", "GET"))).status,
    ).toBe(401);
    expect(
      (
        await adminSecurityCheck(
          jsonRequest("/api/admin/security-check", "GET"),
        )
      ).status,
    ).toBe(401);

    // 20. CSRF / untrusted origin rejected with 403
    const csrfLogin = await loginRoute(
      jsonRequest(
        "/api/auth/login",
        "POST",
        { email: doctorEmail, password: TEST_PASSWORD },
        undefined,
        { origin: "https://evil-attacker.example" },
      ),
    );
    expect(csrfLogin.status).toBe(403);

    const csrfBetterAuth = await betterAuthPost(
      jsonRequest(
        "/api/auth/sign-in/email",
        "POST",
        { email: doctorEmail, password: TEST_PASSWORD },
        undefined,
        { origin: "https://evil-attacker.example" },
      ),
    );
    expect(csrfBetterAuth.status).toBe(403);

    // 14. Persistent PostgreSQL brute-force protection (returns 429 on 6th attempt)
    const bruteEmail = syntheticEmail("bruteforce.target");
    await registerAndVerifyPatient(bruteEmail, "Brute Force Target");

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const r = await signInAndGetCookies(bruteEmail, `WrongPass#${attempt}00`);
      expect(r.res.status).toBe(401);
    }
    const throttled = await signInAndGetCookies(bruteEmail, "WrongPass#600");
    expect(throttled.res.status).toBe(429);

    // Verify security_events table is strictly append-only immutable
    await expect(
      prisma.$executeRawUnsafe(
        "DELETE FROM public.security_events WHERE event_type = 'NONEXISTENT'",
      ),
    ).rejects.toThrow();
  });
});

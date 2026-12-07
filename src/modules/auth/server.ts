import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP } from "better-auth/plugins/email-otp";
import { twoFactor } from "better-auth/plugins/two-factor";
import type { PrismaClient } from "@/generated/prisma/client";
import {
  getResolvedTrustedOrigins,
  getServerEnv,
  isGoogleOAuthConfigured,
  type ServerEnv,
} from "@/platform/config/env";
import { getPrismaClient } from "@/platform/db/prisma";
import {
  buildOtpEmail,
  buildPasswordResetEmail,
  buildSecurityAlertEmail,
  buildVerificationEmail,
  sendPlatformEmail,
} from "@/platform/email";
import { ServiceUnavailableError } from "@/platform/errors";
import { extractTrustedClientIp } from "./rate-limit";
import { recordAuthSecurityEvent } from "./security-audit";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./validation";

export const RECENT_AUTH_WINDOW_SECONDS = 60 * 10; // 10 minutes
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 12; // 12 hours

export interface CreateAuthOptions {
  readonly prisma?: PrismaClient;
  readonly env?: ServerEnv;
  readonly includeNextCookies?: boolean;
  readonly disableBetterAuthRateLimit?: boolean;
}

/**
 * Factory creating a Better Auth 1.7.30 instance backed by MediSphere's
 * restricted PostgreSQL Prisma 7 adapter (`medisphere_*_app`, NOBYPASSRLS).
 *
 * Security Guarantees:
 * - Audited scrypt password hashing (built into Better Auth).
 * - Database-backed sessions with `cookieCache` DISABLED so revoked sessions
 *   and suspended accounts fail closed immediately on the next request.
 * - HttpOnly, SameSite=Lax, Secure (prod) cookies; zero localStorage tokens.
 * - `databaseHooks` block suspended/deactivated accounts and strip any client
 *   privilege escalation fields during signup or OAuth.
 * - `twoFactor` (TOTP + encrypted backup codes + temporary lockout + 2FA OTP)
 *   stamps `sessions.mfa_verified_at` upon verification to block MFA bypass.
 * - `emailOTP` stores OTPs hashed with 3 max attempts and `disableSignUp: true`.
 * - Google OAuth is enabled ONLY when server credentials & flag are valid, with
 *   DB-backed state protection, encrypted OAuth tokens, and implicit linking disabled.
 */
export function createMediSphereAuth(options: CreateAuthOptions = {}) {
  const env = options.env ?? getServerEnv();
  const prisma = options.prisma ?? getPrismaClient();

  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) {
    throw new ServiceUnavailableError(
      "Authentication service requires a configured AUTH_SECRET (>= 32 characters).",
    );
  }

  const isProduction = env.NODE_ENV === "production";
  const trustedOrigins = [...getResolvedTrustedOrigins(env)];
  const googleConfigured = isGoogleOAuthConfigured(env);

  const plugins = [
    twoFactor({
      issuer: "MediSphere",
      skipVerificationOnEnable: false,
      twoFactorCookieMaxAge: 60 * 10,
      backupCodeOptions: {
        amount: 10,
        length: 10,
        storeBackupCodes: "encrypted",
      },
      accountLockout: {
        enabled: true,
        maxAttempts: 5,
      },
      otpOptions: {
        period: 5,
        async sendOTP({ user, otp }) {
          await sendPlatformEmail(
            buildOtpEmail({
              to: user.email,
              otp,
              purpose: "TWO_FACTOR_OTP",
              purposeLabel: "Two-Factor Sign-In",
            }),
            env,
          );
        },
      },
    }),
    emailOTP({
      storeOTP: "hashed",
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      disableSignUp: true,
      sendVerificationOnSignUp: false,
      async sendVerificationOTP({ email, otp, type }) {
        await sendPlatformEmail(
          buildOtpEmail({
            to: email,
            otp,
            purpose: "EMAIL_OTP",
            purposeLabel: type,
          }),
          env,
        );
      },
    }),
    ...(options.includeNextCookies !== false ? [nextCookies()] : []),
  ];

  return betterAuth({
    appName: env.APP_NAME,
    baseURL: env.APP_URL,
    secret: env.AUTH_SECRET,
    trustedOrigins,
    database: prismaAdapter(prisma, {
      provider: "postgresql",
    }),
    advanced: {
      database: {
        generateId: "uuid",
      },
      useSecureCookies: isProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction,
        path: "/",
      },
      ipAddress: {
        disableIpTracking: false,
        ipAddressHeaders: env.TRUST_PROXY_HEADERS
          ? ["x-forwarded-for", "x-real-ip"]
          : [],
      },
    },
    user: {
      modelName: "user",
      additionalFields: {
        accountStatus: {
          type: "string",
          required: false,
          defaultValue: "ACTIVE",
          input: false,
        },
        platformRole: {
          type: "string",
          required: false,
          defaultValue: "NONE",
          input: false,
        },
        mfaEnforced: {
          type: "boolean",
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    session: {
      modelName: "session",
      expiresIn: SESSION_MAX_AGE_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      freshAge: RECENT_AUTH_WINDOW_SECONDS,
      cookieCache: {
        enabled: false,
      },
      additionalFields: {
        revokedAt: {
          type: "date",
          required: false,
          input: false,
        },
        mfaVerifiedAt: {
          type: "date",
          required: false,
          input: false,
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 30,
      async sendResetPassword({ user, token }) {
        const resetUrl = `${env.APP_URL.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
        await sendPlatformEmail(
          buildPasswordResetEmail({
            to: user.email,
            name: user.name,
            resetUrl,
            token,
          }),
          env,
        );
      },
      async onPasswordReset({ user }, request) {
        const requestId =
          request?.headers.get("x-request-id")?.trim() || crypto.randomUUID();
        const clientIp = extractTrustedClientIp(request?.headers, env);
        await recordAuthSecurityEvent({
          eventType: "PASSWORD_RESET_COMPLETED",
          severity: "WARNING",
          userId: user.id,
          requestId,
          clientIp,
          userAgent: request?.headers.get("user-agent") ?? null,
          metadata: { sessionsRevoked: true },
          prisma,
        });
        await sendPlatformEmail(
          buildSecurityAlertEmail({
            to: user.email,
            title: "Your MediSphere password was reset",
            summary:
              "Your account password has been reset and all previous active sessions were signed out.",
          }),
          env,
        );
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      expiresIn: 60 * 60,
      async sendVerificationEmail({ user, token }) {
        const verificationUrl = `${env.APP_URL.replace(/\/$/, "")}/verify-email?token=${encodeURIComponent(token)}`;
        await sendPlatformEmail(
          buildVerificationEmail({
            to: user.email,
            name: user.name,
            verificationUrl,
            token,
          }),
          env,
        );
      },
      async afterEmailVerification(user, request) {
        const requestId =
          request?.headers.get("x-request-id")?.trim() || crypto.randomUUID();
        const clientIp = extractTrustedClientIp(request?.headers, env);
        await recordAuthSecurityEvent({
          eventType: "EMAIL_VERIFIED",
          severity: "INFO",
          userId: user.id,
          requestId,
          clientIp,
          userAgent: request?.headers.get("user-agent") ?? null,
          prisma,
        });
      },
    },
    account: {
      encryptOAuthTokens: true,
      storeStateStrategy: "database",
      skipStateCookieCheck: false,
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        trustedProviders: [],
      },
    },
    socialProviders: googleConfigured
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID!,
            clientSecret: env.GOOGLE_CLIENT_SECRET!,
            prompt: "select_account",
          },
        }
      : {},
    rateLimit: {
      enabled: !options.disableBetterAuthRateLimit,
      storage: "database",
      window: 60,
      max: 30,
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 5 },
        "/send-verification-email": { window: 60, max: 5 },
        "/two-factor/*": { window: 60, max: 8 },
        "/email-otp/*": { window: 60, max: 8 },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // Hard invariant: public signup and OAuth can NEVER grant admin roles or override lifecycle
            return {
              data: {
                ...user,
                email: user.email.trim().toLowerCase(),
                accountStatus: "ACTIVE",
                platformRole: "NONE",
                mfaEnforced: false,
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const owner = await prisma.user.findUnique({
              where: { id: session.userId },
              select: { accountStatus: true },
            });
            if (!owner || owner.accountStatus !== "ACTIVE") {
              return false;
            }
            return { data: session };
          },
        },
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        const requestId =
          ctx.headers?.get("x-request-id")?.trim() || crypto.randomUUID();
        const clientIp = extractTrustedClientIp(ctx.headers, env);
        const userAgent = ctx.headers?.get("user-agent") ?? null;

        if (
          ctx.path === "/two-factor/verify-totp" ||
          ctx.path === "/two-factor/verify-backup-code" ||
          ctx.path === "/two-factor/verify-otp"
        ) {
          const newSessionId = ctx.context.newSession?.session?.id;
          const activeSessionId = ctx.context.session?.session?.id;
          const targetSessionId = newSessionId ?? activeSessionId;
          const targetUserId =
            ctx.context.newSession?.user?.id ?? ctx.context.session?.user?.id;

          if (targetSessionId) {
            await prisma.session
              .update({
                where: { id: targetSessionId },
                data: { mfaVerifiedAt: new Date() },
              })
              .catch(() => {});
          }

          if (targetUserId) {
            await recordAuthSecurityEvent({
              eventType: activeSessionId && !newSessionId
                ? "MFA_ENROLLED"
                : "MFA_VERIFIED",
              severity: "INFO",
              userId: targetUserId,
              requestId,
              clientIp,
              userAgent,
              metadata: { endpoint: ctx.path },
              prisma,
            });
          }
        } else if (ctx.path === "/two-factor/disable") {
          const userId = ctx.context.session?.user?.id;
          if (userId) {
            await recordAuthSecurityEvent({
              eventType: "MFA_DISABLED",
              severity: "HIGH",
              userId,
              requestId,
              clientIp,
              userAgent,
              prisma,
            });
          }
        } else if (ctx.path === "/two-factor/generate-backup-codes") {
          const userId = ctx.context.session?.user?.id;
          if (userId) {
            await recordAuthSecurityEvent({
              eventType: "MFA_BACKUP_CODES_ROTATED",
              severity: "WARNING",
              userId,
              requestId,
              clientIp,
              userAgent,
              prisma,
            });
          }
        } else if (ctx.path === "/sign-out") {
          const userId = ctx.context.session?.user?.id;
          if (userId) {
            await recordAuthSecurityEvent({
              eventType: "LOGOUT",
              severity: "INFO",
              userId,
              requestId,
              clientIp,
              userAgent,
              prisma,
            });
          }
        } else if (ctx.path === "/change-password") {
          const userId = ctx.context.session?.user?.id;
          const userEmail = ctx.context.session?.user?.email;
          if (userId) {
            await recordAuthSecurityEvent({
              eventType: "PASSWORD_CHANGED",
              severity: "WARNING",
              userId,
              requestId,
              clientIp,
              userAgent,
              prisma,
            });
          }
          if (userEmail) {
            await sendPlatformEmail(
              buildSecurityAlertEmail({
                to: userEmail,
                title: "Your MediSphere password was changed",
                summary:
                  "Your MediSphere account password was updated. If you did not make this change, reset your password immediately.",
              }),
              env,
            );
          }
        }
      }),
    },
    plugins,
  });
}

export type MediSphereAuthInstance = ReturnType<typeof createMediSphereAuth>;

interface GlobalAuthContainer {
  __medisphereAuth?: MediSphereAuthInstance | undefined;
}

const globalForAuth = globalThis as unknown as GlobalAuthContainer;

export function getAuth(): MediSphereAuthInstance {
  if (!globalForAuth.__medisphereAuth) {
    globalForAuth.__medisphereAuth = createMediSphereAuth();
  }
  return globalForAuth.__medisphereAuth;
}

export function resetAuthCacheForTests(): void {
  globalForAuth.__medisphereAuth = undefined;
}

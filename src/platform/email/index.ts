import "server-only";
import { getServerEnv, type ServerEnv } from "@/platform/config/env";
import { getLogger } from "@/platform/logging";
import { LocalTestMailboxAdapter } from "./local-mailbox";
import { SmtpEmailAdapter } from "./smtp-adapter";
import type {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  EmailDeliveryStatus,
  EmailMessage,
} from "./types";

export { clearTestMailbox, getTestMailboxMessages } from "./local-mailbox";
export type {
  EmailDeliveryMode,
  EmailDeliveryResult,
  EmailDeliveryStatus,
  EmailMessage,
  EmailTemplateKind,
} from "./types";

class UnconfiguredEmailAdapter implements EmailDeliveryAdapter {
  public readonly mode = "unconfigured" as const;

  public async send(_message: EmailMessage): Promise<EmailDeliveryResult> {
    void _message;
    return {
      delivered: false,
      mode: this.mode,
    };
  }
}

export function getEmailDeliveryStatus(
  env: ServerEnv = getServerEnv(),
): EmailDeliveryStatus {
  if (
    env.EMAIL_LIVE_DELIVERY_ENABLED &&
    env.EMAIL_PROVIDER === "smtp" &&
    env.SMTP_HOST &&
    env.SMTP_FROM
  ) {
    return Object.freeze({
      mode: "live_smtp",
      configured: true,
      liveDeliveryEnabled: true,
      detail: "Live SMTP email delivery is configured and enabled.",
    });
  }

  if (
    env.APP_ENV !== "production" &&
    (env.EMAIL_PROVIDER === "local_test" || env.NODE_ENV === "test")
  ) {
    return Object.freeze({
      mode: "local_test",
      configured: true,
      liveDeliveryEnabled: false,
      detail:
        "Isolated local/test mailbox active. Live outbound email delivery is disabled.",
    });
  }

  return Object.freeze({
    mode: "unconfigured",
    configured: false,
    liveDeliveryEnabled: false,
    detail:
      "Email delivery provider is unconfigured. Real email delivery remains disabled until SMTP credentials and delivery tests succeed.",
  });
}

function resolveEmailAdapter(env: ServerEnv): EmailDeliveryAdapter {
  const status = getEmailDeliveryStatus(env);

  if (status.mode === "live_smtp" && env.SMTP_HOST && env.SMTP_FROM) {
    return new SmtpEmailAdapter({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
      ...(env.SMTP_PASSWORD ? { password: env.SMTP_PASSWORD } : {}),
      from: env.SMTP_FROM,
    });
  }

  if (status.mode === "local_test") {
    return new LocalTestMailboxAdapter();
  }

  return new UnconfiguredEmailAdapter();
}

/**
 * Dispatches an email through the configured adapter without ever logging
 * recipient email addresses, verification links, reset tokens, or OTP codes.
 */
export async function sendPlatformEmail(
  message: EmailMessage,
  env: ServerEnv = getServerEnv(),
): Promise<EmailDeliveryResult> {
  const logger = getLogger("platform.email");
  const adapter = resolveEmailAdapter(env);
  const result = await adapter.send(message);

  logger.info(
    {
      templateKind: message.kind,
      deliveryMode: result.mode,
      delivered: result.delivered,
    },
    "Email delivery processed",
  );

  return result;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildVerificationEmail(params: {
  readonly to: string;
  readonly name: string;
  readonly verificationUrl: string;
  readonly token: string;
}): EmailMessage {
  const safeName = escapeHtml(params.name);
  const safeUrl = escapeHtml(params.verificationUrl);
  return {
    kind: "EMAIL_VERIFICATION",
    to: params.to,
    subject: "Verify your MediSphere email address / আপনার ইমেইল যাচাই করুন",
    text: `Hello ${params.name},\n\nPlease verify your MediSphere email address by opening the secure link below:\n${params.verificationUrl}\n\nThis link expires soon and can only be used once. If you did not register, you can safely ignore this message.`,
    html: `<p>Hello ${safeName},</p><p>Please verify your MediSphere account by opening this single-use link:</p><p><a href="${safeUrl}">Verify Email Address</a></p><p>If you did not create a MediSphere account, you can safely ignore this email.</p>`,
    testMeta: {
      verificationUrl: params.verificationUrl,
      token: params.token,
    },
  };
}

export function buildPasswordResetEmail(params: {
  readonly to: string;
  readonly name: string;
  readonly resetUrl: string;
  readonly token: string;
}): EmailMessage {
  const safeName = escapeHtml(params.name);
  const safeUrl = escapeHtml(params.resetUrl);
  return {
    kind: "PASSWORD_RESET",
    to: params.to,
    subject: "Reset your MediSphere password / পাসওয়ার্ড রিসেট করুন",
    text: `Hello ${params.name},\n\nA password reset was requested for your MediSphere account. Use the single-use link below:\n${params.resetUrl}\n\nAll existing active sessions will be signed out after password reset. If you did not request this, ignore this email.`,
    html: `<p>Hello ${safeName},</p><p>A password reset was requested for your MediSphere account. Use this single-use link:</p><p><a href="${safeUrl}">Reset Password</a></p><p>All existing active sessions will be revoked once your password is updated.</p>`,
    testMeta: {
      resetUrl: params.resetUrl,
      token: params.token,
    },
  };
}

export function buildOtpEmail(params: {
  readonly to: string;
  readonly otp: string;
  readonly purpose: "EMAIL_OTP" | "TWO_FACTOR_OTP";
  readonly purposeLabel: string;
}): EmailMessage {
  return {
    kind: params.purpose,
    to: params.to,
    subject: `MediSphere verification code (${params.purposeLabel})`,
    text: `Your single-use MediSphere verification code for ${params.purposeLabel} is: ${params.otp}\n\nThis code expires in 5 minutes. Never share this code with anyone.`,
    html: `<p>Your single-use MediSphere verification code for <strong>${escapeHtml(params.purposeLabel)}</strong> is:</p><p style="font-size:20px;font-weight:bold;letter-spacing:4px;">${escapeHtml(params.otp)}</p><p>This code expires in 5 minutes. Never share it with anyone.</p>`,
    testMeta: {
      otp: params.otp,
      purposeLabel: params.purposeLabel,
    },
  };
}

export function buildSecurityAlertEmail(params: {
  readonly to: string;
  readonly title: string;
  readonly summary: string;
}): EmailMessage {
  return {
    kind: "SECURITY_ALERT",
    to: params.to,
    subject: `MediSphere Security Notice: ${params.title}`,
    text: `${params.title}\n\n${params.summary}\n\nIf you did not initiate this action, review your MediSphere account security settings immediately.`,
    html: `<p><strong>${escapeHtml(params.title)}</strong></p><p>${escapeHtml(params.summary)}</p><p>If you did not initiate this action, review your MediSphere account security settings immediately.</p>`,
  };
}

/**
 * Builds an organization staff invitation email.
 * The plaintext invitation token is carried ONLY in the outgoing message body
 * and isolated `testMeta` (for in-memory local test mailbox assertions).
 * Plaintext tokens are NEVER persisted in PostgreSQL, NEVER returned via APIs,
 * and NEVER written to application logs.
 */
export function buildOrganizationInvitationEmail(params: {
  readonly to: string;
  readonly organizationName: string;
  readonly role: string;
  readonly branchName?: string | null;
  readonly inviteUrl: string;
  readonly token: string;
  readonly expiresAtIso: string;
}): EmailMessage {
  const safeOrg = escapeHtml(params.organizationName);
  const safeRole = escapeHtml(params.role);
  const safeUrl = escapeHtml(params.inviteUrl);
  const branchText = params.branchName
    ? ` (Branch: ${params.branchName})`
    : "";
  const branchHtml = params.branchName
    ? ` (Branch: <strong>${escapeHtml(params.branchName)}</strong>)`
    : "";

  return {
    kind: "ORGANIZATION_INVITATION",
    to: params.to,
    subject: `MediSphere Organization Invitation — ${params.organizationName}`,
    text: `You have been invited to join ${params.organizationName} on MediSphere with the role ${params.role}${branchText}.\n\nOpen this single-use invitation link with your verified MediSphere account (${params.to}):\n${params.inviteUrl}\n\nThis invitation expires on ${params.expiresAtIso} and can only be accepted by the invited verified email address.`,
    html: `<p>You have been invited to join <strong>${safeOrg}</strong> on MediSphere with the role <strong>${safeRole}</strong>${branchHtml}.</p><p>Open this single-use link while signed in with your verified email address:</p><p><a href="${safeUrl}">Review &amp; Accept Invitation</a></p><p>This invitation expires on ${escapeHtml(params.expiresAtIso)}.</p>`,
    testMeta: {
      inviteUrl: params.inviteUrl,
      token: params.token,
      organizationName: params.organizationName,
      role: params.role,
    },
  };
}


/**
 * Builds a family group invitation email.
 * Plaintext token is carried ONLY in the outgoing message body and isolated
 * `testMeta` (for local test mailbox verification) — NEVER persisted or logged.
 */
export function buildFamilyInvitationEmail(params: {
  readonly to: string;
  readonly familyGroupName: string;
  readonly role: string;
  readonly inviteUrl: string;
  readonly token: string;
  readonly expiresAtIso: string;
}): EmailMessage {
  const safeGroup = escapeHtml(params.familyGroupName);
  const safeRole = escapeHtml(params.role);
  const safeUrl = escapeHtml(params.inviteUrl);

  return {
    kind: "FAMILY_INVITATION",
    to: params.to,
    subject: `MediSphere Family Invitation — ${params.familyGroupName}`,
    text: `You have been invited to join the MediSphere family group "${params.familyGroupName}" as ${params.role}.\n\nNote: Family group membership does NOT automatically grant access to your private medical records.\n\nAccept using your verified MediSphere account (${params.to}):\n${params.inviteUrl}\n\nExpires on ${params.expiresAtIso}.`,
    html: `<p>You have been invited to join the MediSphere family group <strong>${safeGroup}</strong> as <strong>${safeRole}</strong>.</p><p><em>Privacy Notice:</em> Family membership does not automatically grant access to your private health profile or medical records.</p><p><a href="${safeUrl}">Review &amp; Accept Family Invitation</a></p><p>Expires on ${escapeHtml(params.expiresAtIso)}.</p>`,
    testMeta: {
      inviteUrl: params.inviteUrl,
      token: params.token,
      familyGroupName: params.familyGroupName,
      role: params.role,
    },
  };
}


/**
 * Builds a caregiver delegation invitation email.
 * Plaintext token is carried ONLY in the outgoing message body and isolated
 * `testMeta` (for local test mailbox verification) — NEVER persisted or logged.
 */
export function buildCaregiverInvitationEmail(params: {
  readonly to: string;
  readonly relationshipLabel: string;
  readonly proposedScope: string;
  readonly inviteUrl: string;
  readonly token: string;
  readonly expiresAtIso: string;
}): EmailMessage {
  const safeRel = escapeHtml(params.relationshipLabel);
  const safeScope = escapeHtml(params.proposedScope);
  const safeUrl = escapeHtml(params.inviteUrl);

  return {
    kind: "CAREGIVER_INVITATION",
    to: params.to,
    subject: `MediSphere Caregiver Invitation (${params.relationshipLabel})`,
    text: `You have been invited to serve as a MediSphere caregiver (${params.relationshipLabel}, scope: ${params.proposedScope}).\n\nPrivacy Notice: Accepting this relationship does NOT automatically grant access to private medical or baseline health information; explicit patient consent is required separately.\n\nAccept using your verified MediSphere account (${params.to}):\n${params.inviteUrl}\n\nExpires on ${params.expiresAtIso}.`,
    html: `<p>You have been invited to serve as a MediSphere caregiver (<strong>${safeRel}</strong>, scope: <strong>${safeScope}</strong>).</p><p><em>Privacy Notice:</em> Accepting this relationship does not automatically grant access to private health information; explicit patient consent is required separately.</p><p><a href="${safeUrl}">Review &amp; Accept Caregiver Invitation</a></p><p>Expires on ${escapeHtml(params.expiresAtIso)}.</p>`,
    testMeta: {
      inviteUrl: params.inviteUrl,
      token: params.token,
      relationshipLabel: params.relationshipLabel,
      proposedScope: params.proposedScope,
    },
  };
}

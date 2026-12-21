export type EmailTemplateKind =
  | "EMAIL_VERIFICATION"
  | "PASSWORD_RESET"
  | "EMAIL_OTP"
  | "TWO_FACTOR_OTP"
  | "SECURITY_ALERT"
  | "ACCOUNT_NOTIFICATION"
  | "ORGANIZATION_INVITATION"
  | "FAMILY_INVITATION"
  | "CAREGIVER_INVITATION";

export type EmailDeliveryMode = "live_smtp" | "local_test" | "unconfigured";

export interface EmailMessage {
  readonly kind: EmailTemplateKind;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /**
   * Optional structured metadata for isolated in-process test verification ONLY.
   * NEVER logged, NEVER serialized to HTTP APIs, NEVER sent over SMTP.
   */
  readonly testMeta?: Readonly<Record<string, string>>;
}

export interface EmailDeliveryResult {
  readonly delivered: boolean;
  readonly mode: EmailDeliveryMode;
  readonly messageId?: string;
}

export interface EmailDeliveryStatus {
  readonly mode: EmailDeliveryMode;
  readonly configured: boolean;
  readonly liveDeliveryEnabled: boolean;
  readonly detail: string;
}

export interface EmailDeliveryAdapter {
  readonly mode: EmailDeliveryMode;
  send(message: EmailMessage): Promise<EmailDeliveryResult>;
}

import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  EmailMessage,
} from "./types";

export interface SmtpAdapterConfig {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly user?: string;
  readonly password?: string;
  readonly from: string;
}

/**
 * Real SMTP email delivery adapter backed by Nodemailer.
 * Only instantiated when `EMAIL_LIVE_DELIVERY_ENABLED=true` and validated
 * SMTP configuration is present.
 */
export class SmtpEmailAdapter implements EmailDeliveryAdapter {
  public readonly mode = "live_smtp" as const;
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: SmtpAdapterConfig) {
    this.from = config.from;
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user && config.password
        ? {
            auth: {
              user: config.user,
              pass: config.password,
            },
          }
        : {}),
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000,
    });
  }

  public async send(message: EmailMessage): Promise<EmailDeliveryResult> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });

    return {
      delivered: true,
      mode: this.mode,
      messageId: info.messageId,
    };
  }
}

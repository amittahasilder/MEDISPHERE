import "server-only";
import crypto from "node:crypto";
import { getServerEnv, type ServerEnv } from "@/platform/config/env";
import { AuthorizationError, ConflictError, ValidationError } from "@/platform/errors";
import type {
  CheckoutSessionResult,
  CreateCheckoutInput,
  PaymentProviderAdapter,
  RefundExecutionResult,
  RefundRequestInput,
} from "./adapter";

export type SandboxScenario =
  | "SUCCEEDED"
  | "FAILED"
  | "PENDING"
  | "CANCELED"
  | "DUPLICATE_CONFIRMATION"
  | "INVALID_AMOUNT"
  | "FULL_REFUND"
  | "PARTIAL_REFUND";

export interface SandboxAdapterOptions {
  readonly env?: ServerEnv;
  readonly signingSecret?: string;
}

/**
 * Enforces MediSphere's fail-closed sandbox payment boundary:
 * - Prohibited in `NODE_ENV=production` or `APP_ENV=production`.
 * - Prohibited whenever `LIVE_PAYMENTS_ENABLED=true` (sandbox may NEVER enter live workflows).
 * - Requires explicit `SANDBOX_PAYMENTS_ENABLED=true` opt-in in non-production.
 */
export function assertSandboxPaymentsPermitted(
  env: ServerEnv = getServerEnv(),
): void {
  if (env.NODE_ENV === "production" || env.APP_ENV === "production") {
    throw new AuthorizationError(
      "MockSandboxPaymentAdapter is strictly disabled in production environments.",
    );
  }
  if (env.LIVE_PAYMENTS_ENABLED) {
    throw new ConflictError(
      "Sandbox payment execution is blocked while LIVE_PAYMENTS_ENABLED is active.",
    );
  }
  if (!env.SANDBOX_PAYMENTS_ENABLED) {
    throw new AuthorizationError(
      "Sandbox payment execution is disabled by default. Set SANDBOX_PAYMENTS_ENABLED=true in non-production to enable synthetic testing.",
    );
  }
}

export function assertLiveProvidersDisabled(
  env: ServerEnv = getServerEnv(),
): void {
  if (env.LIVE_PAYMENTS_ENABLED || env.BKASH_LIVE_ENABLED || env.SSLCOMMERZ_LIVE_ENABLED) {
    return;
  }
  throw new AuthorizationError(
    "Live payment gateways (bKash, SSLCOMMERZ) remain disabled pending merchant and regulatory sign-off.",
  );
}

/**
 * Development- and test-only synthetic implementation of `PaymentProviderAdapter`.
 * Every response carries `isSimulated: true` and `MOCK_SANDBOX` markers.
 */
export class MockSandboxPaymentAdapter implements PaymentProviderAdapter {
  public readonly provider = "MOCK_SANDBOX" as const;
  public readonly supportsRecurringAgreements = false;
  private readonly env: ServerEnv;
  private readonly signingSecret: string;

  constructor(options: SandboxAdapterOptions = {}) {
    this.env = options.env ?? getServerEnv();
    assertSandboxPaymentsPermitted(this.env);
    this.signingSecret =
      options.signingSecret ??
      this.env.AUTH_SECRET ??
      "medisphere_dev_sandbox_only_ephemeral_hmac_key";
  }

  public async createCheckout(
    input: CreateCheckoutInput,
  ): Promise<CheckoutSessionResult> {
    assertSandboxPaymentsPermitted(this.env);
    if (input.amount.paisa <= 0n) {
      throw new ValidationError(
        "MockSandboxPaymentAdapter requires a strictly positive payable BDT amount.",
      );
    }

    const digest = crypto
      .createHash("sha256")
      .update(`${input.referenceId}:${input.idempotencyKey}:${input.amount.paisa}`)
      .digest("hex")
      .slice(0, 16)
      .toUpperCase();

    const providerSessionId = `SANDBOX_SESS_${digest}`;
    return {
      provider: "MOCK_SANDBOX",
      providerSessionId,
      checkoutUrl: `${this.env.APP_URL}/sandbox/checkout/${providerSessionId}`,
      isSimulated: true,
    };
  }

  public signSyntheticEvent(rawPayload: string): string {
    assertSandboxPaymentsPermitted(this.env);
    return crypto
      .createHmac("sha256", this.signingSecret)
      .update(rawPayload)
      .digest("hex");
  }

  public async verifyWebhookSignature(
    rawPayload: string,
    headers: Readonly<Record<string, string | undefined>>,
  ): Promise<boolean> {
    assertSandboxPaymentsPermitted(this.env);
    const provided =
      headers["x-medisphere-sandbox-signature"] ??
      headers["X-MediSphere-Sandbox-Signature"];
    if (!provided) return false;
    const expected = this.signSyntheticEvent(rawPayload);
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  public async issueRefund(
    input: RefundRequestInput,
  ): Promise<RefundExecutionResult> {
    assertSandboxPaymentsPermitted(this.env);
    if (input.amount.paisa <= 0n) {
      throw new ValidationError("Refund amount must be strictly positive.");
    }
    if (!input.providerTransactionId.startsWith("SANDBOX_")) {
      throw new ValidationError(
        "MockSandboxPaymentAdapter can only refund SANDBOX transactions.",
      );
    }

    const digest = crypto
      .createHash("sha256")
      .update(`${input.providerTransactionId}:${input.idempotencyKey}:${input.amount.paisa}`)
      .digest("hex")
      .slice(0, 16)
      .toUpperCase();

    return {
      provider: "MOCK_SANDBOX",
      providerRefundId: `SANDBOX_REF_${digest}`,
      accepted: true,
      isSimulated: true,
    };
  }
}

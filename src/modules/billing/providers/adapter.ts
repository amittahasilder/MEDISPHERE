import type { BdtMoney } from "@/platform/money";

/**
 * Supported payment provider adapter identifiers.
 * Live gateways (BKASH, SSLCOMMERZ) remain hard-disabled until verified merchant
 * credentials, authorization, and integration tests are completed.
 */
export type PaymentProviderCode = "MOCK_SANDBOX" | "BKASH" | "SSLCOMMERZ";

export interface CreateCheckoutInput {
  readonly idempotencyKey: string;
  readonly referenceId: string;
  readonly amount: BdtMoney;
  readonly description: string;
  readonly returnUrl: string;
  readonly cancelUrl: string;
}

export interface CheckoutSessionResult {
  readonly provider: PaymentProviderCode;
  readonly providerSessionId: string;
  readonly checkoutUrl: string;
  readonly isSimulated: boolean;
}

export interface RefundRequestInput {
  readonly idempotencyKey: string;
  readonly providerTransactionId: string;
  readonly amount: BdtMoney;
  readonly reason: string;
}

export interface RefundExecutionResult {
  readonly provider: PaymentProviderCode;
  readonly providerRefundId: string;
  readonly accepted: boolean;
  readonly isSimulated: boolean;
}

export interface PaymentProviderAdapter {
  readonly provider: PaymentProviderCode;
  readonly supportsRecurringAgreements: boolean;
  createCheckout(input: CreateCheckoutInput): Promise<CheckoutSessionResult>;
  issueRefund(input: RefundRequestInput): Promise<RefundExecutionResult>;
  verifyWebhookSignature(
    rawPayload: string,
    headers: Readonly<Record<string, string | undefined>>,
  ): Promise<boolean>;
}

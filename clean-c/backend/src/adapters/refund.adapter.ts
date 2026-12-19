import { env } from '../config/env';
import { AppError } from '../lib/errors';

export interface RefundExecutionInput {
  provider: 'RAZORPAY' | 'DEV_MOCK';
  providerPaymentId: string | null;
  amountInr: number;
  refundId: string;
  notes?: Record<string, string>;
}

export interface RefundExecutionResult {
  provider: 'RAZORPAY' | 'DEV_MOCK';
  providerRefundId: string;
  /** `processed` means the provider accepted the refund; `pending` means it is queued. */
  providerStatus: 'processed' | 'pending';
  isMock: boolean;
}

/**
 * Raised when no live refund provider is configured. Callers must treat this as
 * a safe failure: the refund stays out of PROCESSED so an operator can retry
 * after configuring Razorpay, rather than being falsely marked as paid out.
 */
export class RefundNotConfiguredError extends AppError {
  constructor(message = 'Refund provider is not configured. Configure Razorpay to execute refunds.') {
    super(400, 'REFUND_NOT_CONFIGURED', message);
  }
}

export const refundAdapter = {
  isAvailable(): { available: boolean; mode: 'RAZORPAY' | 'DEV_MOCK' | 'UNCONFIGURED' } {
    if (env.razorpayConfigured) return { available: true, mode: 'RAZORPAY' };
    if (env.devMockPaymentEnabled) return { available: true, mode: 'DEV_MOCK' };
    return { available: false, mode: 'UNCONFIGURED' };
  },

  /**
   * Executes a refund against the provider that captured the original payment.
   *
   * The provider is chosen from the captured payment, not from current config,
   * so a mock-captured payment is always refunded in mock mode and a live
   * Razorpay payment is always refunded through Razorpay.
   */
  async executeRefund(input: RefundExecutionInput): Promise<RefundExecutionResult> {
    if (input.amountInr <= 0) {
      throw new AppError(400, 'REFUND_AMOUNT_INVALID', 'Refund amount must be greater than zero.');
    }

    if (input.provider === 'DEV_MOCK') {
      if (!env.devMockPaymentEnabled) {
        throw new RefundNotConfiguredError(
          'This payment was captured in mock mode but mock payments are disabled in this environment.',
        );
      }
      return {
        provider: 'DEV_MOCK',
        providerRefundId: `mock_rfnd_${input.refundId}`,
        providerStatus: 'processed',
        isMock: true,
      };
    }

    if (!env.razorpayConfigured) {
      throw new RefundNotConfiguredError();
    }
    if (!input.providerPaymentId) {
      throw new RefundNotConfiguredError(
        'Captured payment has no Razorpay payment id; cannot execute a live refund.',
      );
    }

    const amountPaise = Math.round(input.amountInr * 100);
    const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');

    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.providerPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          notes: {
            cleanCRefundId: input.refundId,
            ...(input.notes ?? {}),
          },
        }),
      },
    );

    if (!res.ok) {
      const text = await res.text();
      throw new AppError(
        502,
        'REFUND_PROVIDER_ERROR',
        `Razorpay refund failed (${res.status}). No refund was recorded as processed.`,
        { providerResponse: text.slice(0, 500) },
      );
    }

    const data = (await res.json()) as { id?: string; status?: string };
    if (!data.id) {
      throw new AppError(
        502,
        'REFUND_PROVIDER_ERROR',
        'Razorpay refund response did not include a refund id.',
      );
    }

    return {
      provider: 'RAZORPAY',
      providerRefundId: data.id,
      providerStatus: data.status === 'pending' ? 'pending' : 'processed',
      isMock: false,
    };
  },
};

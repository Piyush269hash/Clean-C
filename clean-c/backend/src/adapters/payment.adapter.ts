import crypto from 'node:crypto';
import { env } from '../config/env';
import { BadRequestError } from '../lib/errors';

export interface CreatePaymentOrderInput {
  orderId: string;
  amountInr: number;
  receipt: string;
}

export interface CreatePaymentOrderResult {
  provider: 'RAZORPAY' | 'DEV_MOCK';
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
  isMock: boolean;
  keyId?: string;
}

export interface VerifyPaymentInput {
  provider: 'RAZORPAY' | 'DEV_MOCK';
  providerOrderId: string;
  providerPaymentId: string;
  signature?: string;
}

/**
 * HMAC-SHA256 of the exact webhook bytes. Exported so tests can prove that a
 * re-serialized body produces a different signature than the received bytes.
 */
export function signWebhookPayload(secret: string, rawBody: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

export const paymentAdapter = {
  isAvailable(): { available: boolean; mode: 'RAZORPAY' | 'DEV_MOCK' | 'UNCONFIGURED' } {
    if (env.razorpayConfigured) return { available: true, mode: 'RAZORPAY' };
    if (env.devMockPaymentEnabled) return { available: true, mode: 'DEV_MOCK' };
    return { available: false, mode: 'UNCONFIGURED' };
  },

  async createOrder(input: CreatePaymentOrderInput): Promise<CreatePaymentOrderResult> {
    const amountPaise = Math.round(input.amountInr * 100);

    if (env.razorpayConfigured) {
      // Production Razorpay Order API call via fetch (no extra SDK dependency required)
      const auth = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: input.receipt,
          notes: { cleanCOrderId: input.orderId },
        }),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new BadRequestError(`Razorpay order creation failed: ${text}`, 'PAYMENT_PROVIDER_ERROR');
      }
      const data = (await res.json()) as { id: string };
      return {
        provider: 'RAZORPAY',
        providerOrderId: data.id,
        amountPaise,
        currency: 'INR',
        isMock: false,
        keyId: env.RAZORPAY_KEY_ID,
      };
    }

    if (env.devMockPaymentEnabled) {
      return {
        provider: 'DEV_MOCK',
        providerOrderId: `mock_order_${crypto.randomBytes(6).toString('hex')}`,
        amountPaise,
        currency: 'INR',
        isMock: true,
      };
    }

    throw new BadRequestError(
      'Payment provider is not configured. Configure Razorpay credentials.',
      'PAYMENT_NOT_CONFIGURED',
    );
  },

  verifySignature(input: VerifyPaymentInput): boolean {
    if (input.provider === 'DEV_MOCK') {
      if (!env.devMockPaymentEnabled) return false;
      return Boolean(input.providerOrderId && input.providerPaymentId);
    }

    if (!env.razorpayConfigured || !input.signature) return false;
    const body = `${input.providerOrderId}|${input.providerPaymentId}`;
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest('hex');

    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(input.signature, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  },

  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string | undefined): boolean {
    if (!signatureHeader) return false;
    if (env.devMockPaymentEnabled && !env.razorpayConfigured) {
      return signatureHeader === 'dev-mock-webhook-signature';
    }
    if (!env.RAZORPAY_WEBHOOK_SECRET) return false;
    const expected = signWebhookPayload(env.RAZORPAY_WEBHOOK_SECRET, rawBody);
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(signatureHeader, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  },
};

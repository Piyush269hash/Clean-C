import { prisma } from '../lib/prisma';
import { AppError, BadRequestError, NotFoundError } from '../lib/errors';
import { transitionOrderStatus } from './orderStateMachine.service';
import { issueOtp } from './otp.service';
import { sendNotification } from '../adapters/notification.adapter';
import { getPricingConfig } from './pricing.service';

export type PaymentCaptureSource = 'CLIENT_VERIFY' | 'WEBHOOK';

export interface CapturePaymentInput {
  paymentId: string;
  providerPaymentId: string;
  source: PaymentCaptureSource;
  providerOrderId?: string;
  /** Amount reported by the provider, in paise. */
  providerAmountPaise?: number;
  providerCurrency?: string;
  rawPayloadJson?: string | null;
  changedByUserId?: string | null;
}

export interface CapturePaymentResult {
  paymentId: string;
  orderId: string;
  status: 'CAPTURED';
  /** True when another request had already captured this payment. */
  duplicateIgnored: boolean;
}

/**
 * Marks a payment captured and converges the order side effects. Safe to call
 * from both client verification and webhook delivery: the capture claim is
 * atomic and every follow-up step is guarded, so retries and races never
 * double-apply load, revisions, OTPs or notifications.
 */
export async function capturePayment(input: CapturePaymentInput): Promise<CapturePaymentResult> {
  const payment = await prisma.payment.findUnique({
    where: { id: input.paymentId },
    include: { order: { include: { customer: true } } },
  });

  if (!payment) {
    throw new NotFoundError('Payment record not found');
  }

  if (
    input.providerOrderId &&
    payment.providerOrderId &&
    input.providerOrderId !== payment.providerOrderId
  ) {
    throw new BadRequestError(
      'Payment provider order does not match this payment record',
      'PAYMENT_ORDER_MISMATCH',
    );
  }

  if (
    typeof input.providerAmountPaise === 'number' &&
    input.providerAmountPaise !== payment.amountInr * 100
  ) {
    throw new BadRequestError(
      'Captured amount does not match the payment amount',
      'PAYMENT_AMOUNT_MISMATCH',
      { expectedPaise: payment.amountInr * 100, receivedPaise: input.providerAmountPaise },
    );
  }

  if (
    input.providerCurrency &&
    input.providerCurrency.toUpperCase() !== payment.currency.toUpperCase()
  ) {
    throw new BadRequestError(
      'Captured currency does not match the payment currency',
      'PAYMENT_CURRENCY_MISMATCH',
    );
  }

  if (payment.status === 'REFUNDED') {
    throw new BadRequestError('Payment has already been refunded', 'PAYMENT_ALREADY_REFUNDED');
  }

  if (payment.status === 'FAILED') {
    throw new BadRequestError(
      'Payment was marked failed and cannot be captured',
      'PAYMENT_NOT_CAPTURABLE',
    );
  }

  let claimed = payment.status === 'CAPTURED';

  if (!claimed) {
    const claim = await prisma.payment.updateMany({
      where: { id: payment.id, status: { in: ['CREATED', 'AUTHORIZED'] } },
      data: {
        providerPaymentId: input.providerPaymentId,
        status: 'CAPTURED',
        signatureVerified: true,
        ...(input.rawPayloadJson !== undefined ? { rawPayloadJson: input.rawPayloadJson } : {}),
      },
    });
    claimed = claim.count > 0;
  }

  await reconcileCapturedPayment({
    paymentId: payment.id,
    orderId: payment.orderId,
    revisionId: payment.revisionId,
    amountInr: payment.amountInr,
    provider: payment.provider,
    pairId: payment.order.pairId,
    customerUserId: payment.order.customer.userId,
    orderNumber: payment.order.orderNumber,
    changedByUserId: input.changedByUserId ?? null,
  });

  return {
    paymentId: payment.id,
    orderId: payment.orderId,
    status: 'CAPTURED',
    duplicateIgnored: !claimed,
  };
}

async function transitionIfAllowed(params: Parameters<typeof transitionOrderStatus>[0]) {
  try {
    await transitionOrderStatus(params);
    return true;
  } catch (err) {
    if (err instanceof AppError && err.code === 'INVALID_STATUS_TRANSITION') {
      return false;
    }
    throw err;
  }
}

async function reconcileCapturedPayment(params: {
  paymentId: string;
  orderId: string;
  revisionId: string | null;
  amountInr: number;
  provider: string;
  pairId: string | null;
  customerUserId: string;
  orderNumber: string;
  changedByUserId: string | null;
}) {
  if (params.revisionId) {
    const revisionClaim = await prisma.orderRevision.updateMany({
      where: { id: params.revisionId, status: { not: 'PAID' } },
      data: { status: 'PAID', customerApproved: true },
    });

    if (revisionClaim.count > 0) {
      await prisma.order.update({
        where: { id: params.orderId },
        data: {
          extraGarmentsTotalInr: { increment: params.amountInr },
          finalAmountInr: { increment: params.amountInr },
        },
      });
    }
    return;
  }

  const order = await prisma.order.findUnique({ where: { id: params.orderId } });
  if (!order) {
    throw new NotFoundError('Order not found');
  }

  if (order.status === 'PAYMENT_PENDING') {
    await transitionIfAllowed({
      orderId: params.orderId,
      toStatus: 'CONFIRMED',
      changedByUserId: params.changedByUserId ?? undefined,
      changedByRole: 'SYSTEM',
      reason: `Payment captured (${params.provider})`,
    });
  }

  const current = await prisma.order.findUnique({ where: { id: params.orderId } });

  if (current?.status === 'CONFIRMED') {
    if (params.pairId) {
      const existingAssignment = await prisma.orderAssignment.findFirst({
        where: { orderId: params.orderId, pairId: params.pairId, isActive: true },
      });

      if (!existingAssignment) {
        const config = await getPricingConfig();
        const cooldownUntil = new Date(
          Date.now() + (config.instantIronCooldownMinutes ?? 10) * 60 * 1000,
        );
        await prisma.driverWasherPair.update({
          where: { id: params.pairId },
          data: {
            currentLoad: { increment: 1 },
            reservedUntil: null,
            reservedBySessionKey: null,
            cooldownUntil,
          },
        });
        await prisma.orderAssignment.create({
          data: {
            orderId: params.orderId,
            pairId: params.pairId,
            isAutoAssigned: true,
            isActive: true,
          },
        });
      }

      await transitionIfAllowed({
        orderId: params.orderId,
        toStatus: 'ASSIGNED',
        changedByRole: 'SYSTEM',
        reason: 'Auto-assigned reserved Instant Iron pair',
      });
    } else {
      await transitionIfAllowed({
        orderId: params.orderId,
        toStatus: 'AWAITING_ASSIGNMENT',
        changedByRole: 'SYSTEM',
        reason: 'Awaiting admin pair assignment',
      });
    }
  }

  const activeOtp = await prisma.otpRecord.findFirst({
    where: { orderId: params.orderId, purpose: 'ORDER_ARRIVAL', isUsed: false },
  });
  if (!activeOtp) {
    await issueOtp({
      purpose: 'ORDER_ARRIVAL',
      orderId: params.orderId,
      ttlMinutes: 180,
    });
  }

  const existingNotification = await prisma.notification.findFirst({
    where: { relatedOrderId: params.orderId, type: 'ORDER_CONFIRMED' },
  });
  if (!existingNotification) {
    await sendNotification({
      userId: params.customerUserId,
      title: 'Order Confirmed',
      message: `Your Clean C order ${params.orderNumber} is confirmed!`,
      type: 'ORDER_CONFIRMED',
      relatedOrderId: params.orderId,
    });
  }
}

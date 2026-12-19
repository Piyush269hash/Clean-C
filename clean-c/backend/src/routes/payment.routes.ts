import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { paymentAdapter } from '../adapters/payment.adapter';
import { BadRequestError, ForbiddenError, NotFoundError } from '../lib/errors';
import { capturePayment } from '../services/paymentCapture.service';
import { logger } from '../lib/logger';

export const paymentRouter = Router();

const initiateSchema = z.object({
  orderId: z.string().min(1),
  revisionId: z.string().optional(),
});

const verifySchema = z.object({
  paymentId: z.string().min(1),
  providerOrderId: z.string().min(1),
  providerPaymentId: z.string().min(1),
  signature: z.string().optional(),
});

paymentRouter.get('/status', requireAuth, (_req, res) => {
  res.json(paymentAdapter.isAvailable());
});

paymentRouter.post(
  '/initiate',
  requireAuth,
  requireRole('CUSTOMER'),
  validateBody(initiateSchema),
  async (req, res, next) => {
    try {
      const { orderId, revisionId } = req.body;
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: { customer: true },
      });

      if (!order) throw new NotFoundError('Order not found');
      if (order.customerId !== req.user!.customerProfileId) {
        throw new ForbiddenError('Cannot pay for another customer order');
      }

      // If Instant Iron, verify reservation has not expired
      if (order.serviceType === 'INSTANT_IRON' && order.reservationExpiresAt) {
        if (order.reservationExpiresAt.getTime() < Date.now()) {
          throw new BadRequestError(
            'Your Instant Iron reservation has expired. Please check availability again.',
            'RESERVATION_EXPIRED',
          );
        }
      }

      let amountInr = order.finalAmountInr;
      if (revisionId) {
        const rev = await prisma.orderRevision.findUnique({ where: { id: revisionId } });
        if (!rev || rev.orderId !== order.id) throw new NotFoundError('Order revision not found');
        if (rev.status === 'PAID') throw new BadRequestError('Revision already paid');
        amountInr = rev.additionalAmountInr;
      } else if (order.status !== 'PAYMENT_PENDING') {
        throw new BadRequestError('Order is already paid or not in PAYMENT_PENDING state');
      }

      const idempotencyKey = `pay_${order.id}_${revisionId ?? 'initial'}_${amountInr}`;
      const existingPayment = await prisma.payment.findUnique({ where: { idempotencyKey } });
      if (existingPayment && existingPayment.status === 'CAPTURED') {
        throw new BadRequestError('Payment already completed for this order', 'DUPLICATE_PAYMENT');
      }

      if (existingPayment && existingPayment.status === 'CREATED') {
        return res.json({
          paymentId: existingPayment.id,
          provider: existingPayment.provider,
          providerOrderId: existingPayment.providerOrderId,
          amountInr: existingPayment.amountInr,
          isMock: existingPayment.isMock,
        });
      }

      const providerOrder = await paymentAdapter.createOrder({
        orderId: order.id,
        amountInr,
        receipt: order.orderNumber,
      });

      const payment = await prisma.payment.create({
        data: {
          orderId: order.id,
          revisionId: revisionId ?? null,
          provider: providerOrder.provider,
          providerOrderId: providerOrder.providerOrderId,
          idempotencyKey,
          amountInr,
          status: 'CREATED',
          isMock: providerOrder.isMock,
        },
      });

      res.json({
        paymentId: payment.id,
        provider: payment.provider,
        providerOrderId: payment.providerOrderId,
        amountInr: payment.amountInr,
        isMock: payment.isMock,
        keyId: providerOrder.keyId,
      });
    } catch (err) {
      next(err);
    }
  },
);

paymentRouter.post(
  '/verify',
  requireAuth,
  requireRole('CUSTOMER'),
  validateBody(verifySchema),
  async (req, res, next) => {
    try {
      const { paymentId, providerOrderId, providerPaymentId, signature } = req.body;
      const payment = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: { order: { include: { customer: true } } },
      });

      if (!payment) throw new NotFoundError('Payment record not found');
      if (payment.order.customerId !== req.user!.customerProfileId) {
        throw new ForbiddenError('Cannot verify payment for another customer');
      }

      if (payment.status === 'CAPTURED') {
        return res.json({ verified: true, orderId: payment.orderId, duplicateIgnored: true });
      }

      const valid = paymentAdapter.verifySignature({
        provider: payment.provider as 'RAZORPAY' | 'DEV_MOCK',
        providerOrderId,
        providerPaymentId,
        signature,
      });

      if (!valid) {
        await prisma.payment.updateMany({
          where: { id: payment.id, status: { in: ['CREATED', 'AUTHORIZED'] } },
          data: { status: 'FAILED' },
        });
        throw new BadRequestError('Payment signature verification failed', 'INVALID_PAYMENT_SIGNATURE');
      }

      const result = await capturePayment({
        paymentId: payment.id,
        providerOrderId,
        providerPaymentId,
        source: 'CLIENT_VERIFY',
        changedByUserId: req.user!.id,
      });

      res.json({
        verified: true,
        orderId: result.orderId,
        paymentStatus: result.status,
        ...(result.duplicateIgnored ? { duplicateIgnored: true } : {}),
      });
    } catch (err) {
      next(err);
    }
  },
);

interface RazorpayPaymentEntity {
  id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
}

interface RazorpayWebhookEvent {
  event?: string;
  payload?: { payment?: { entity?: RazorpayPaymentEntity } };
}

paymentRouter.post('/webhook', async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'] as string | undefined;
    const rawBody = req.rawBody;

    if (!rawBody || rawBody.length === 0) {
      throw new BadRequestError('Webhook request body is required', 'WEBHOOK_BODY_MISSING');
    }

    // Signature is computed over the exact received bytes. Never re-serialize.
    if (!paymentAdapter.verifyWebhookSignature(rawBody, signature)) {
      throw new BadRequestError('Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    let event: RazorpayWebhookEvent;
    try {
      event = JSON.parse(rawBody.toString('utf8')) as RazorpayWebhookEvent;
    } catch {
      throw new BadRequestError('Webhook body is not valid JSON', 'WEBHOOK_INVALID_JSON');
    }

    const entity = event.payload?.payment?.entity;
    const providerOrderId = entity?.order_id;
    const rawPayloadJson = rawBody.toString('utf8');

    if (!providerOrderId) {
      res.json({ received: true });
      return;
    }

    const payment = await prisma.payment.findFirst({ where: { providerOrderId } });

    if (!payment) {
      logger.warn('Webhook referenced an unknown payment order', { providerOrderId });
      res.json({ received: true });
      return;
    }

    if (event.event === 'payment.captured') {
      if (!entity?.id) {
        throw new BadRequestError('Captured payment is missing an id', 'WEBHOOK_PAYMENT_ID_MISSING');
      }

      await capturePayment({
        paymentId: payment.id,
        providerOrderId,
        providerPaymentId: entity.id,
        providerAmountPaise: typeof entity.amount === 'number' ? entity.amount : undefined,
        providerCurrency: entity.currency,
        source: 'WEBHOOK',
        rawPayloadJson,
      });
    } else if (event.event === 'payment.failed') {
      await prisma.payment.updateMany({
        where: { id: payment.id, status: { in: ['CREATED', 'AUTHORIZED'] } },
        data: { status: 'FAILED', rawPayloadJson },
      });
    }

    res.json({ received: true });
  } catch (err) {
    next(err);
  }
});

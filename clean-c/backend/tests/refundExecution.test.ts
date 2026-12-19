import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { executeRefund, transitionRefundStatus } from '../src/services/refundExecution.service';

const CUSTOMER_PHONE = '+919876543210';

let customerId = '';
let addressId = '';
let adminUserId = '';

const createdOrderIds: string[] = [];
const createdPaymentIds: string[] = [];
const createdRefundIds: string[] = [];

let seq = 0;

function unique(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now()}-${seq}`;
}

function isoDate(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

async function createOrderWithPayment(options: {
  status?: string;
  amountInr?: number;
  provider?: 'DEV_MOCK' | 'RAZORPAY';
  providerPaymentId?: string | null;
}) {
  const amount = options.amountInr ?? 11;
  const order = await prisma.order.create({
    data: {
      orderNumber: unique('TEST-REFUND'),
      customerId,
      addressId,
      serviceType: 'ONLY_IRON',
      washingMethod: 'NONE',
      status: options.status ?? 'CANCELLED',
      scheduledDate: isoDate(),
      totalGarmentCount: 1,
      serviceSubtotalInr: amount,
      finalAmountInr: amount,
    },
  });
  createdOrderIds.push(order.id);

  const payment = await prisma.payment.create({
    data: {
      orderId: order.id,
      provider: options.provider ?? 'DEV_MOCK',
      providerPaymentId:
        options.providerPaymentId === undefined ? `mock_pay_${order.id}` : options.providerPaymentId,
      amountInr: amount,
      status: 'CAPTURED',
      isMock: (options.provider ?? 'DEV_MOCK') === 'DEV_MOCK',
    },
  });
  createdPaymentIds.push(payment.id);

  return { order, payment };
}

async function createRefund(paymentId: string, orderId: string, amountInr: number, status = 'APPROVED') {
  const refund = await prisma.refund.create({
    data: {
      orderId,
      paymentId,
      initiatedByUserId: adminUserId,
      approvedByAdminId: status === 'APPROVED' ? adminUserId : null,
      amountInr,
      reason: 'Test refund',
      category: 'ADMIN_OVERRIDE',
      status,
    },
  });
  createdRefundIds.push(refund.id);
  return refund;
}

beforeAll(async () => {
  const customerUser = await prisma.user.findUnique({
    where: { phone: CUSTOMER_PHONE },
    include: { customerProfile: true },
  });
  if (!customerUser?.customerProfile) {
    throw new Error('Seeded customer missing; run `npx tsx prisma/seed.ts` first');
  }
  customerId = customerUser.customerProfile.id;

  const address = await prisma.address.findFirst({ where: { customerId, deletedAt: null } });
  if (!address) throw new Error('Seeded customer address missing');
  addressId = address.id;

  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!admin) throw new Error('Seeded admin missing');
  adminUserId = admin.id;
});

afterAll(async () => {
  if (createdRefundIds.length > 0) {
    await prisma.refund.deleteMany({ where: { id: { in: createdRefundIds } } });
  }
  if (createdPaymentIds.length > 0) {
    await prisma.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
  }
  if (createdOrderIds.length > 0) {
    const scope = { in: createdOrderIds };
    await prisma.notification.deleteMany({ where: { relatedOrderId: scope } });
    await prisma.orderAssignment.deleteMany({ where: { orderId: scope } });
    await prisma.orderStatusHistory.deleteMany({ where: { orderId: scope } });
    await prisma.auditLog.deleteMany({ where: { entityId: scope } });
    await prisma.order.deleteMany({ where: { id: scope } });
  }
  await prisma.auditLog.deleteMany({ where: { entityId: { in: createdRefundIds } } });
});

describe('Refund execution', () => {
  it('processes a full mock refund and moves the payment and order to REFUNDED', async () => {
    const { order, payment } = await createOrderWithPayment({ status: 'CANCELLED', amountInr: 11 });
    const refund = await createRefund(payment.id, order.id, 11);

    const result = await executeRefund({
      refundId: refund.id,
      actorUserId: adminUserId,
    });

    expect(result.status).toBe('PROCESSED');
    expect(result.isMock).toBe(true);
    expect(result.providerRefundId).toContain('mock_rfnd_');

    const [refundReloaded, paymentReloaded, orderReloaded] = await Promise.all([
      prisma.refund.findUnique({ where: { id: refund.id } }),
      prisma.payment.findUnique({ where: { id: payment.id } }),
      prisma.order.findUnique({ where: { id: order.id } }),
    ]);

    expect(refundReloaded?.status).toBe('PROCESSED');
    expect(refundReloaded?.providerRefundId).toContain('mock_rfnd_');
    expect(paymentReloaded?.status).toBe('REFUNDED');
    expect(orderReloaded?.status).toBe('REFUNDED');

    const audit = await prisma.auditLog.findFirst({
      where: { entityId: refund.id, action: 'REFUND_PROCESSED' },
    });
    expect(audit).not.toBeNull();
  });

  it('refuses to execute the same refund twice', async () => {
    const { order, payment } = await createOrderWithPayment({ amountInr: 11 });
    const refund = await createRefund(payment.id, order.id, 11);

    await executeRefund({ refundId: refund.id, actorUserId: adminUserId });

    await expect(
      executeRefund({ refundId: refund.id, actorUserId: adminUserId }),
    ).rejects.toMatchObject({ code: 'REFUND_NOT_EXECUTABLE' });
  });

  it('leaves the payment CAPTURED after a partial refund', async () => {
    const { order, payment } = await createOrderWithPayment({ status: 'CANCELLED', amountInr: 11 });
    const refund = await createRefund(payment.id, order.id, 5);

    const result = await executeRefund({ refundId: refund.id, actorUserId: adminUserId });
    expect(result.status).toBe('PROCESSED');

    const [paymentReloaded, orderReloaded] = await Promise.all([
      prisma.payment.findUnique({ where: { id: payment.id } }),
      prisma.order.findUnique({ where: { id: order.id } }),
    ]);

    expect(paymentReloaded?.status).toBe('CAPTURED');
    expect(orderReloaded?.status).toBe('CANCELLED');
  });

  it('fails safely as REFUND_NOT_CONFIGURED for a live payment without Razorpay keys', async () => {
    const { order, payment } = await createOrderWithPayment({
      provider: 'RAZORPAY',
      providerPaymentId: null,
      amountInr: 11,
    });
    const refund = await createRefund(payment.id, order.id, 11);

    await expect(
      executeRefund({ refundId: refund.id, actorUserId: adminUserId }),
    ).rejects.toMatchObject({ code: 'REFUND_NOT_CONFIGURED' });

    const refundReloaded = await prisma.refund.findUnique({ where: { id: refund.id } });
    expect(refundReloaded?.status).toBe('FAILED');

    const paymentReloaded = await prisma.payment.findUnique({ where: { id: payment.id } });
    expect(paymentReloaded?.status).toBe('CAPTURED');
  });

  it('enforces refund transitions and blocks direct PROCESSED updates', async () => {
    const { order, payment } = await createOrderWithPayment({ amountInr: 11 });
    const refund = await createRefund(payment.id, order.id, 11, 'REQUESTED');

    await expect(
      transitionRefundStatus({
        refundId: refund.id,
        toStatus: 'PROCESSED',
        actorUserId: adminUserId,
      }),
    ).rejects.toMatchObject({ code: 'REFUND_REQUIRES_EXECUTION' });

    const approved = await transitionRefundStatus({
      refundId: refund.id,
      toStatus: 'APPROVED',
      actorUserId: adminUserId,
      notes: 'Approved by admin',
    });
    expect(approved.status).toBe('APPROVED');

    await expect(
      transitionRefundStatus({
        refundId: refund.id,
        toStatus: 'REQUESTED',
        actorUserId: adminUserId,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REFUND_TRANSITION' });
  });
});

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { verifyOtp } from '../services/otp.service';
import { transitionOrderStatus } from '../services/orderStateMachine.service';
import { getPricingConfig } from '../services/pricing.service';
import { sendNotification } from '../adapters/notification.adapter';
import { BadRequestError, ForbiddenError, NotFoundError } from '../lib/errors';

export const washerRouter = Router();

washerRouter.use(requireAuth, requireRole('WASHER'));

async function getWasherPair(employeeId: string) {
  const today = new Date().toISOString().slice(0, 10);
  return prisma.driverWasherPair.findFirst({
    where: { washerId: employeeId, serviceDate: today, isActive: true },
    include: {
      driver: { include: { user: { select: { name: true, phone: true } } } },
      washer: { include: { user: { select: { name: true, phone: true } } } },
    },
  });
}

washerRouter.get('/dashboard', async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const employee = await prisma.employeeProfile.findUnique({
      where: { id: empId },
      include: { user: { select: { name: true, phone: true } } },
    });
    const pair = await getWasherPair(empId);

    const orders = pair
      ? await prisma.order.findMany({
          where: { pairId: pair.id, isCancelled: false },
          include: {
            address: true,
            items: true,
            revisions: true,
            customer: { include: { user: { select: { name: true, phone: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];

    res.json({ employee, pair, orders });
  } catch (err) {
    next(err);
  }
});

washerRouter.get('/orders/:id', async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        address: true,
        items: true,
        revisions: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
        customer: { include: { user: { select: { name: true, phone: true } } } },
      },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) {
      throw new ForbiddenError('You can only view orders assigned to your pair');
    }
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

const verifyOtpSchema = z.object({
  code: z.string().length(6),
});

washerRouter.post('/orders/:id/verify-otp', validateBody(verifyOtpSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { customer: true },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) {
      throw new ForbiddenError('Cannot verify OTP for an unassigned order');
    }

    await verifyOtp({
      purpose: 'ORDER_ARRIVAL',
      orderId: order.id,
      code: req.body.code,
      verifiedByUserId: req.user!.id,
    });

    const updated = await transitionOrderStatus({
      orderId: order.id,
      toStatus: 'OTP_VERIFIED',
      changedByUserId: req.user!.id,
      changedByRole: 'WASHER',
      reason: 'Arrival OTP verified by Washer Aunty',
    });

    await sendNotification({
      userId: order.customer.userId,
      title: 'OTP Verified',
      message: `Arrival OTP verified for order ${order.orderNumber}.`,
      type: 'OTP_VERIFIED',
      relatedOrderId: order.id,
    });

    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

const verifyGarmentsSchema = z.object({
  items: z.array(
    z.object({
      orderItemId: z.string().min(1),
      verifiedQuantity: z.number().int().min(0).max(200),
      discrepancyNotes: z.string().max(300).optional(),
    }),
  ),
});

washerRouter.post('/orders/:id/verify-garments', validateBody(verifyGarmentsSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { items: true },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) throw new ForbiddenError();

    for (const entry of req.body.items) {
      await prisma.orderItem.update({
        where: { id: entry.orderItemId },
        data: {
          verifiedQuantity: entry.verifiedQuantity,
          discrepancyNotes: entry.discrepancyNotes ?? null,
        },
      });
    }

    const updatedItems = await prisma.orderItem.findMany({ where: { orderId: order.id } });
    res.json({ items: updatedItems });
  } catch (err) {
    next(err);
  }
});

const extraClothesSchema = z.object({
  extraWashCount: z.number().int().min(0).max(50).default(0),
  extraIronCount: z.number().int().min(0).max(50).default(0),
  notes: z.string().max(500).optional(),
});

washerRouter.post('/orders/:id/extra-clothes', validateBody(extraClothesSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { customer: true },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) throw new ForbiddenError();

    if (req.body.extraWashCount === 0 && req.body.extraIronCount === 0) {
      throw new BadRequestError('Specify at least one extra garment');
    }

    const config = await getPricingConfig();
    const additionalAmountInr =
      req.body.extraWashCount * (config.extraWashPriceInr ?? 18) +
      req.body.extraIronCount * (config.extraIronPriceInr ?? 18);

    const revision = await prisma.orderRevision.create({
      data: {
        orderId: order.id,
        requestedByEmployeeId: empId,
        status: 'PENDING_CUSTOMER',
        itemsJson: JSON.stringify({
          extraWashCount: req.body.extraWashCount,
          extraIronCount: req.body.extraIronCount,
        }),
        additionalAmountInr,
        notes: req.body.notes ?? null,
      },
    });

    await sendNotification({
      userId: order.customer.userId,
      title: 'Extra Garment Approval Needed',
      message: `Washer Aunty reported extra clothes for order ${order.orderNumber} (₹${additionalAmountInr}). Please review and approve.`,
      type: 'EXTRA_GARMENT_APPROVAL',
      relatedOrderId: order.id,
    });

    res.status(201).json({ revision });
  } catch (err) {
    next(err);
  }
});

washerRouter.post('/orders/:id/start', async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { customer: true },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) throw new ForbiddenError();

    if (order.status !== 'OTP_VERIFIED') {
      throw new BadRequestError('Arrival OTP must be verified before starting service', 'OTP_REQUIRED');
    }

    const updated = await transitionOrderStatus({
      orderId: order.id,
      toStatus: 'IN_PROGRESS',
      changedByUserId: req.user!.id,
      changedByRole: 'WASHER',
      reason: 'Service started by Washer Aunty',
    });

    await sendNotification({
      userId: order.customer.userId,
      title: 'Service Started',
      message: `Your laundry/ironing service for ${order.orderNumber} has started.`,
      type: 'SERVICE_STARTED',
      relatedOrderId: order.id,
    });

    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

washerRouter.post('/orders/:id/complete', async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { items: true, customer: true },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) throw new ForbiddenError();

    const unverified = order.items.some((item) => item.verifiedQuantity === null);
    if (unverified) {
      throw new BadRequestError(
        'Please verify all garment quantities before completing the order.',
        'GARMENT_VERIFICATION_REQUIRED',
      );
    }

    const updated = await transitionOrderStatus({
      orderId: order.id,
      toStatus: 'COMPLETED',
      changedByUserId: req.user!.id,
      changedByRole: 'WASHER',
      reason: 'Service completed by Washer Aunty',
    });

    await sendNotification({
      userId: order.customer.userId,
      title: 'Service Completed',
      message: `Your Clean C order ${order.orderNumber} is complete! Please share your feedback.`,
      type: 'SERVICE_COMPLETED',
      relatedOrderId: order.id,
    });

    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

const issueSchema = z.object({
  orderId: z.string().optional(),
  type: z.enum(['ISSUE', 'EMERGENCY', 'DISCREPANCY']),
  description: z.string().min(3).max(1000),
});

washerRouter.post('/issues', validateBody(issueSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getWasherPair(empId);

    if (req.body.type === 'EMERGENCY') {
      await prisma.employeeProfile.update({
        where: { id: empId },
        data: { status: 'EMERGENCY' },
      });
    }

    const issue = await prisma.employeeIssue.create({
      data: {
        orderId: req.body.orderId ?? null,
        employeeId: empId,
        pairId: pair?.id ?? null,
        type: req.body.type,
        description: req.body.description,
      },
    });
    res.status(201).json({ issue });
  } catch (err) {
    next(err);
  }
});

washerRouter.get('/attendance', async (req, res, next) => {
  try {
    const records = await prisma.employeeAttendance.findMany({
      where: { employeeId: req.user!.employeeProfileId! },
      orderBy: { date: 'desc' },
      take: 30,
    });
    res.json({ attendance: records });
  } catch (err) {
    next(err);
  }
});

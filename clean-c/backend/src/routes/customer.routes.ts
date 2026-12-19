import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { calculateOrderPrice, getPricingConfig } from '../services/pricing.service';
import { buildCustomerTimeline, transitionOrderStatus } from '../services/orderStateMachine.service';
import { calculateCancellationRefund } from '../services/refund.service';
import { sendNotification } from '../adapters/notification.adapter';
import { BadRequestError, ForbiddenError, NotFoundError } from '../lib/errors';
import { SERVICE_TYPES, WASHING_METHODS } from '../config/constants';

export const customerRouter = Router();

// Public catalog endpoints (garments, service areas, slots, maps status)
customerRouter.get('/catalog/garments', async (_req, res, next) => {
  try {
    const garments = await prisma.garmentCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    const config = await getPricingConfig();
    res.json({ garments, pricingConfig: config });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/catalog/service-areas', async (_req, res, next) => {
  try {
    const areas = await prisma.serviceArea.findMany({
      where: { isEnabled: true, isAdminExceptionOnly: false },
      orderBy: { name: 'asc' },
    });
    res.json({ serviceAreas: areas });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/catalog/slots', async (req, res, next) => {
  try {
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const slots = await prisma.timeSlot.findMany({
      where: { isActive: true },
      orderBy: { startTime: 'asc' },
    });

    const bookings = await prisma.order.groupBy({
      by: ['scheduledSlotId'],
      where: {
        scheduledDate: date,
        isCancelled: false,
        status: { not: 'PAYMENT_PENDING' },
      },
      _count: { id: true },
    });
    const countMap = new Map(bookings.map((b) => [b.scheduledSlotId, b._count.id]));

    const enriched = slots.map((slot) => {
      const booked = countMap.get(slot.id) ?? 0;
      return {
        ...slot,
        bookedCount: booked,
        availableCapacity: slot.isBreak ? 0 : Math.max(0, slot.maxCapacity - booked),
      };
    });

    res.json({ date, slots: enriched });
  } catch (err) {
    next(err);
  }
});

// Authenticated customer endpoints
customerRouter.use(requireAuth, requireRole('CUSTOMER'));

customerRouter.get('/profile', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        customerProfile: true,
      },
    });
    res.json({ profile: user });
  } catch (err) {
    next(err);
  }
});

const updateProfileSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  email: z.string().email().optional().nullable(),
});

customerRouter.patch('/profile', validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        ...(req.body.name ? { name: req.body.name } : {}),
        ...(req.body.email !== undefined ? { email: req.body.email } : {}),
      },
      select: { id: true, name: true, phone: true, email: true },
    });
    res.json({ profile: updated });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/addresses', async (req, res, next) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { customerId: req.user!.customerProfileId!, deletedAt: null },
      include: { serviceArea: { select: { id: true, name: true, isEnabled: true } } },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({ addresses });
  } catch (err) {
    next(err);
  }
});

const createAddressSchema = z.object({
  label: z.string().min(1).max(40).default('Home'),
  line1: z.string().min(3).max(200),
  line2: z.string().max(200).optional(),
  landmark: z.string().max(150).optional(),
  areaName: z.string().min(2).max(120),
  pincode: z.string().regex(/^\d{6}$/, 'Pincode must be a 6-digit number'),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  isDefault: z.boolean().optional(),
});

customerRouter.post('/addresses', validateBody(createAddressSchema), async (req, res, next) => {
  try {
    const { pincode } = req.body;
    const areas = await prisma.serviceArea.findMany({ where: { isEnabled: true } });
    const matchedArea = areas.find((a) => {
      const pins = JSON.parse(a.pincodesJson) as string[];
      return pins.includes(pincode);
    });

    if (!matchedArea) {
      throw new BadRequestError(
        `Sorry, Clean C does not currently serve pincode ${pincode} in Jaipur.`,
        'UNSUPPORTED_SERVICE_AREA',
      );
    }

    if (req.body.isDefault) {
      await prisma.address.updateMany({
        where: { customerId: req.user!.customerProfileId! },
        data: { isDefault: false },
      });
    }

    const address = await prisma.address.create({
      data: {
        customerId: req.user!.customerProfileId!,
        label: req.body.label,
        line1: req.body.line1,
        line2: req.body.line2 ?? null,
        landmark: req.body.landmark ?? null,
        areaName: req.body.areaName,
        pincode,
        lat: req.body.lat ?? null,
        lng: req.body.lng ?? null,
        serviceAreaId: matchedArea.id,
        isDefault: Boolean(req.body.isDefault),
      },
      include: { serviceArea: { select: { id: true, name: true } } },
    });

    res.status(201).json({ address });
  } catch (err) {
    next(err);
  }
});

const quoteSchema = z.object({
  serviceType: z.enum([
    SERVICE_TYPES.ONLY_WASH,
    SERVICE_TYPES.ONLY_IRON,
    SERVICE_TYPES.WASH_IRON_COMBO,
    SERVICE_TYPES.INSTANT_IRON,
  ]),
  washingMethod: z.enum([WASHING_METHODS.MACHINE, WASHING_METHODS.HAND, WASHING_METHODS.NONE]),
  items: z.array(
    z.object({
      garmentCategoryId: z.string().min(1),
      quantity: z.number().int().min(1).max(200),
    }),
  ),
  etaMinutes: z.number().int().min(1).max(180).optional().nullable(),
});

customerRouter.post('/orders/quote', validateBody(quoteSchema), async (req, res, next) => {
  try {
    const breakdown = await calculateOrderPrice(req.body);
    res.json({ breakdown });
  } catch (err) {
    next(err);
  }
});

const createOrderSchema = quoteSchema.extend({
  addressId: z.string().min(1),
  scheduledSlotId: z.string().optional().nullable(),
  scheduledDate: z.string().optional().nullable(),
  pairId: z.string().optional().nullable(),
  sessionKey: z.string().optional().nullable(),
  idempotencyKey: z.string().min(6).max(120).optional(),
});

customerRouter.post('/orders', validateBody(createOrderSchema), async (req, res, next) => {
  try {
    const customerId = req.user!.customerProfileId!;

    if (req.body.idempotencyKey) {
      const existing = await prisma.order.findUnique({
        where: { idempotencyKey: req.body.idempotencyKey },
        include: { items: true },
      });
      if (existing) {
        if (existing.customerId !== customerId) {
          throw new ForbiddenError('Duplicate idempotency key');
        }
        return res.status(200).json({ order: existing, duplicateIgnored: true });
      }
    }

    const address = await prisma.address.findFirst({
      where: { id: req.body.addressId, customerId, deletedAt: null },
      include: { serviceArea: true },
    });
    if (!address) throw new NotFoundError('Address not found');
    if (address.serviceArea && !address.serviceArea.isEnabled) {
      throw new BadRequestError('Selected service area is currently disabled', 'SERVICE_AREA_DISABLED');
    }

    // Validate scheduled slot if not Instant Iron
    if (req.body.serviceType !== 'INSTANT_IRON') {
      if (!req.body.scheduledSlotId || !req.body.scheduledDate) {
        throw new BadRequestError('Scheduled date and time slot are required', 'SLOT_REQUIRED');
      }
      const slot = await prisma.timeSlot.findUnique({ where: { id: req.body.scheduledSlotId } });
      if (!slot || !slot.isActive || slot.isBreak) {
        throw new BadRequestError('Selected time slot is unavailable or is a break period', 'SLOT_UNAVAILABLE');
      }
      const bookedCount = await prisma.order.count({
        where: {
          scheduledSlotId: slot.id,
          scheduledDate: req.body.scheduledDate,
          isCancelled: false,
          status: { not: 'PAYMENT_PENDING' },
        },
      });
      if (bookedCount >= slot.maxCapacity) {
        throw new BadRequestError('Selected time slot is full. Please choose another slot.', 'SLOT_FULL');
      }
    }

    // If Instant Iron, verify active 7-minute reservation
    let reservationExpiresAt: Date | null = null;
    if (req.body.serviceType === 'INSTANT_IRON') {
      if (!req.body.pairId || !req.body.sessionKey) {
        throw new BadRequestError('Instant Iron requires a reserved pair and session key', 'RESERVATION_REQUIRED');
      }
      const pair = await prisma.driverWasherPair.findUnique({ where: { id: req.body.pairId } });
      if (
        !pair ||
        pair.reservedBySessionKey !== req.body.sessionKey ||
        !pair.reservedUntil ||
        pair.reservedUntil.getTime() < Date.now()
      ) {
        throw new BadRequestError('Pair reservation is invalid or expired', 'RESERVATION_EXPIRED');
      }
      reservationExpiresAt = pair.reservedUntil;
    }

    const breakdown = await calculateOrderPrice({
      serviceType: req.body.serviceType,
      washingMethod: req.body.washingMethod,
      items: req.body.items,
      etaMinutes: req.body.etaMinutes,
    });

    const orderNumber = `CC-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const order = await prisma.order.create({
      data: {
        orderNumber,
        idempotencyKey: req.body.idempotencyKey ?? null,
        customerId,
        addressId: address.id,
        pairId: req.body.pairId ?? null,
        serviceType: req.body.serviceType,
        washingMethod: req.body.washingMethod,
        status: 'PAYMENT_PENDING',
        scheduledSlotId: req.body.scheduledSlotId ?? null,
        scheduledDate: req.body.scheduledDate ?? new Date().toISOString().slice(0, 10),
        totalGarmentCount: breakdown.totalGarmentCount,
        serviceSubtotalInr: breakdown.serviceSubtotalInr,
        comboDiscountInr: breakdown.comboDiscountInr,
        handWashSurchargeInr: breakdown.handWashSurchargeInr,
        bookingFeeInr: breakdown.bookingFeeInr,
        finalAmountInr: breakdown.finalAmountInr,
        etaMinutes: req.body.etaMinutes ?? null,
        reservationExpiresAt,
        items: {
          create: breakdown.items,
        },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: 'PAYMENT_PENDING',
            changedByUserId: req.user!.id,
            changedByRole: 'CUSTOMER',
            reason: 'Order created awaiting payment',
          },
        },
      },
      include: { items: true, address: true },
    });

    res.status(201).json({ order, breakdown });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/orders', async (req, res, next) => {
  try {
    const orders = await prisma.order.findMany({
      where: { customerId: req.user!.customerProfileId! },
      include: {
        items: true,
        address: true,
        scheduledSlot: true,
        pair: {
          include: {
            driver: { include: { user: { select: { name: true, phone: true } } } },
            washer: { include: { user: { select: { name: true, phone: true } } } },
          },
        },
        payments: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/orders/:id', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        items: true,
        address: true,
        scheduledSlot: true,
        revisions: { orderBy: { createdAt: 'desc' } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
        payments: { orderBy: { createdAt: 'desc' } },
        refunds: { orderBy: { createdAt: 'desc' } },
        reviews: true,
        complaints: { orderBy: { createdAt: 'desc' } },
        pair: {
          include: {
            driver: { include: { user: { select: { name: true, phone: true } } } },
            washer: { include: { user: { select: { name: true, phone: true } } } },
          },
        },
      },
    });

    if (!order) throw new NotFoundError('Order not found');
    if (order.customerId !== req.user!.customerProfileId) {
      throw new ForbiddenError('Cannot access another customer order');
    }

    const timeline = buildCustomerTimeline(order.status, order.statusHistory);
    res.json({ order, timeline });
  } catch (err) {
    next(err);
  }
});

customerRouter.post('/orders/:id/cancel', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { payments: { where: { status: 'CAPTURED' }, take: 1 } },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (order.customerId !== req.user!.customerProfileId) {
      throw new ForbiddenError('Cannot cancel another customer order');
    }

    const refundCalc = calculateCancellationRefund({
      status: order.status,
      bookingFeeInr: order.bookingFeeInr,
      finalAmountInr: order.finalAmountInr,
    });

    await transitionOrderStatus({
      orderId: order.id,
      toStatus: 'CANCELLED',
      changedByUserId: req.user!.id,
      changedByRole: 'CUSTOMER',
      reason: req.body?.reason || 'Cancelled by customer',
    });

    let refund = null;
    if (refundCalc.eligible && refundCalc.amountInr > 0 && order.payments[0]) {
      refund = await prisma.refund.create({
        data: {
          orderId: order.id,
          paymentId: order.payments[0].id,
          initiatedByUserId: req.user!.id,
          amountInr: refundCalc.amountInr,
          reason: refundCalc.reason,
          category: 'CANCELLATION',
          status: 'PENDING',
        },
      });
      await transitionOrderStatus({
        orderId: order.id,
        toStatus: 'REFUND_PENDING',
        changedByRole: 'SYSTEM',
        reason: refundCalc.reason,
      });
    }

    res.json({ cancelled: true, refundCalc, refund });
  } catch (err) {
    next(err);
  }
});

customerRouter.post('/orders/:id/revisions/:revId/respond', async (req, res, next) => {
  try {
    const approve = Boolean(req.body?.approve);
    const rev = await prisma.orderRevision.findUnique({
      where: { id: String(req.params.revId) },
      include: { order: true },
    });
    if (!rev || rev.orderId !== req.params.id) throw new NotFoundError('Revision not found');
    if (rev.order.customerId !== req.user!.customerProfileId) {
      throw new ForbiddenError('Cannot respond to another customer revision');
    }

    const updated = await prisma.orderRevision.update({
      where: { id: rev.id },
      data: {
        customerApproved: approve,
        status: approve ? 'APPROVED' : 'REJECTED',
      },
    });
    res.json({ revision: updated });
  } catch (err) {
    next(err);
  }
});

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  washerRating: z.number().int().min(1).max(5).optional(),
  driverRating: z.number().int().min(1).max(5).optional(),
  comment: z.string().max(1000).optional(),
});

customerRouter.post('/orders/:id/review', validateBody(reviewSchema), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: String(req.params.id) } });
    if (!order) throw new NotFoundError('Order not found');
    if (order.customerId !== req.user!.customerProfileId) throw new ForbiddenError();
    if (order.status !== 'COMPLETED') {
      throw new BadRequestError('Only completed orders can be reviewed');
    }

    const review = await prisma.customerReview.create({
      data: {
        orderId: order.id,
        customerId: req.user!.customerProfileId!,
        rating: req.body.rating,
        washerRating: req.body.washerRating ?? null,
        driverRating: req.body.driverRating ?? null,
        comment: req.body.comment ?? null,
      },
    });
    res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
});

const complaintSchema = z.object({
  orderId: z.string().min(1),
  category: z.enum([
    'WASH_DAMAGE',
    'IRON_DAMAGE',
    'POOR_QUALITY',
    'LOST_CLOTHES',
    'BEHAVIOR',
    'DELAY',
    'OTHER',
  ]),
  description: z.string().min(5).max(1500),
});

customerRouter.post('/complaints', validateBody(complaintSchema), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.body.orderId } });
    if (!order) throw new NotFoundError('Order not found');
    if (order.customerId !== req.user!.customerProfileId) throw new ForbiddenError();

    const config = await getPricingConfig();
    if (order.completedAt) {
      const hoursSinceCompletion = (Date.now() - order.completedAt.getTime()) / (1000 * 60 * 60);
      if (hoursSinceCompletion > config.complaintWindowHours) {
        throw new BadRequestError(
          `Complaints must be reported within ${config.complaintWindowHours} hours of order completion.`,
          'COMPLAINT_WINDOW_EXPIRED',
        );
      }
    }

    const complaint = await prisma.complaint.create({
      data: {
        orderId: order.id,
        customerId: req.user!.customerProfileId!,
        category: req.body.category,
        description: req.body.description,
      },
    });

    await sendNotification({
      userId: req.user!.id,
      title: 'Support Ticket Received',
      message: `We have received your ${req.body.category} report for order ${order.orderNumber}.`,
      type: 'COMPLAINT_CREATED',
      relatedOrderId: order.id,
    });

    res.status(201).json({ complaint });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/complaints', async (req, res, next) => {
  try {
    const complaints = await prisma.complaint.findMany({
      where: { customerId: req.user!.customerProfileId! },
      include: { order: { select: { orderNumber: true, status: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ complaints });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/notifications', async (req, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

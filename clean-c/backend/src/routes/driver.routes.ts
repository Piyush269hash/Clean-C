import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { transitionOrderStatus } from '../services/orderStateMachine.service';
import { mapsAdapter } from '../adapters/maps.adapter';
import { sendNotification } from '../adapters/notification.adapter';
import { ForbiddenError, NotFoundError } from '../lib/errors';

export const driverRouter = Router();

driverRouter.use(requireAuth, requireRole('DRIVER'));

async function getDriverPair(employeeId: string) {
  const today = new Date().toISOString().slice(0, 10);
  return prisma.driverWasherPair.findFirst({
    where: { driverId: employeeId, serviceDate: today, isActive: true },
    include: {
      washer: { include: { user: { select: { name: true, phone: true } } } },
      driver: { include: { user: { select: { name: true, phone: true } } } },
    },
  });
}

driverRouter.get('/dashboard', async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const employee = await prisma.employeeProfile.findUnique({
      where: { id: empId },
      include: { user: { select: { name: true, phone: true } } },
    });
    const pair = await getDriverPair(empId);

    const orders = pair
      ? await prisma.order.findMany({
          where: { pairId: pair.id, isCancelled: false },
          include: {
            address: true,
            items: true,
            customer: { include: { user: { select: { name: true, phone: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];

    const enrichedOrders = orders.map((o) => ({
      ...o,
      navigationUrl:
        o.address.lat !== null && o.address.lng !== null
          ? mapsAdapter.buildExternalNavigationUrl({ lat: o.address.lat, lng: o.address.lng })
          : null,
    }));

    res.json({ employee, pair, orders: enrichedOrders });
  } catch (err) {
    next(err);
  }
});

driverRouter.get('/orders/:id', async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getDriverPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: {
        address: true,
        items: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
        customer: { include: { user: { select: { name: true, phone: true } } } },
      },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) {
      throw new ForbiddenError('You can only view orders assigned to your pair');
    }

    res.json({
      order,
      navigationUrl:
        order.address.lat !== null && order.address.lng !== null
          ? mapsAdapter.buildExternalNavigationUrl({ lat: order.address.lat, lng: order.address.lng })
          : null,
    });
  } catch (err) {
    next(err);
  }
});

const statusSchema = z.object({
  status: z.enum(['EN_ROUTE', 'ARRIVED', 'CUSTOMER_UNAVAILABLE']),
  reason: z.string().max(300).optional(),
  callAttempts: z.number().int().min(0).max(20).optional(),
  waitedMinutes: z.number().int().min(0).max(60).optional(),
});

driverRouter.post('/orders/:id/status', validateBody(statusSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getDriverPair(empId);
    const order = await prisma.order.findUnique({
      where: { id: String(req.params.id) },
      include: { customer: true },
    });
    if (!order) throw new NotFoundError('Order not found');
    if (!pair || order.pairId !== pair.id) {
      throw new ForbiddenError('You can only update orders assigned to your pair');
    }

    const updated = await transitionOrderStatus({
      orderId: order.id,
      toStatus: req.body.status,
      changedByUserId: req.user!.id,
      changedByRole: 'DRIVER',
      reason: req.body.reason,
    });

    if (req.body.status === 'CUSTOMER_UNAVAILABLE') {
      await prisma.employeeIssue.create({
        data: {
          orderId: order.id,
          employeeId: empId,
          pairId: pair.id,
          type: 'CUSTOMER_UNAVAILABLE',
          description: req.body.reason || 'Customer unavailable after 5 min wait',
          callAttempts: req.body.callAttempts ?? 2,
          waitedMinutes: req.body.waitedMinutes ?? 5,
        },
      });
    }

    await sendNotification({
      userId: order.customer.userId,
      title: req.body.status === 'EN_ROUTE' ? 'Clean C Team On the Way' : `Order Update: ${req.body.status}`,
      message: `Order ${order.orderNumber} status updated to ${req.body.status}.`,
      type: 'ORDER_STATUS_UPDATE',
      relatedOrderId: order.id,
    });

    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().optional(),
  orderId: z.string().optional(),
});

driverRouter.post('/location', validateBody(locationSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const emp = await prisma.employeeProfile.findUnique({ where: { id: empId } });
    if (!emp || !emp.locationSharingEnabled || emp.status === 'OFFLINE') {
      throw new ForbiddenError('Location tracking is only allowed while on duty with sharing enabled');
    }

    const pair = await getDriverPair(empId);
    await prisma.employeeProfile.update({
      where: { id: empId },
      data: { currentLat: req.body.lat, currentLng: req.body.lng, lastLocationAt: new Date() },
    });
    if (pair) {
      await prisma.driverWasherPair.update({
        where: { id: pair.id },
        data: { currentLat: req.body.lat, currentLng: req.body.lng },
      });
    }

    const log = await prisma.gpsLocationUpdate.create({
      data: {
        employeeId: empId,
        pairId: pair?.id ?? null,
        orderId: req.body.orderId ?? null,
        lat: req.body.lat,
        lng: req.body.lng,
        accuracyMeters: req.body.accuracyMeters ?? null,
        isOnDuty: true,
      },
    });

    res.json({ recorded: true, id: log.id });
  } catch (err) {
    next(err);
  }
});

const issueSchema = z.object({
  orderId: z.string().optional(),
  type: z.enum(['ISSUE', 'EMERGENCY']),
  description: z.string().min(3).max(1000),
});

driverRouter.post('/issues', validateBody(issueSchema), async (req, res, next) => {
  try {
    const empId = req.user!.employeeProfileId!;
    const pair = await getDriverPair(empId);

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

driverRouter.get('/attendance', async (req, res, next) => {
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

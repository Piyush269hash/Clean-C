import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { recordAuditLog } from '../lib/audit';
import { transitionOrderStatus } from '../services/orderStateMachine.service';
import { assignPairToOrder } from '../services/assignment.service';
import { calculateDamageCompensation } from '../services/refund.service';
import { validateRefundAmount, COMMITTED_REFUND_STATUSES } from '../services/refund.service';
import { executeRefund, transitionRefundStatus } from '../services/refundExecution.service';
import { mapsAdapter } from '../adapters/maps.adapter';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { getPricingConfig } from '../services/pricing.service';
import {
  DEFAULT_PRICING_CONFIG,
  EMPLOYEE_STATUSES,
  POLICY_WINDOW_RECONCILIATION,
  UNRESOLVED_OWNER_DECISIONS,
  type OrderStatus,
} from '../config/constants';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('ADMIN'));

// 1. Dashboard Overview (with operational infographics data)
adminRouter.get('/dashboard', async (_req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const startOfToday = new Date(`${today}T00:00:00.000Z`);
    const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

    const [
      todayOrders,
      last7DaysOrders,
      pendingRefunds,
      pairsToday,
      availableEmployees,
      openComplaintsList,
      openIssuesList,
      awaitingAssignmentList,
    ] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: startOfToday } },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          serviceType: true,
          finalAmountInr: true,
          etaMinutes: true,
          address: { select: { areaName: true } },
        },
      }),
      prisma.order.findMany({
        where: { createdAt: { gte: sevenDaysAgo } },
        select: { createdAt: true, status: true, finalAmountInr: true },
      }),
      prisma.refund.count({ where: { status: { in: ['REQUESTED', 'PENDING', 'APPROVED'] } } }),
      prisma.driverWasherPair.findMany({
        where: { serviceDate: today, isActive: true },
        include: {
          driver: { include: { user: { select: { name: true } } } },
          washer: { include: { user: { select: { name: true } } } },
        },
      }),
      prisma.employeeProfile.count({ where: { isActive: true, status: 'AVAILABLE' } }),
      prisma.complaint.findMany({
        where: { status: { in: ['OPEN', 'INVESTIGATING'] } },
        include: { order: { select: { orderNumber: true } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.employeeIssue.findMany({
        where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
        include: {
          employee: { include: { user: { select: { name: true, role: true } } } },
          order: { select: { orderNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      prisma.order.findMany({
        where: { status: 'AWAITING_ASSIGNMENT' },
        include: {
          customer: { include: { user: { select: { name: true } } } },
          address: { select: { areaName: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 5,
      }),
    ]);

    // Service mix breakdown
    const serviceMixMap: Record<string, { count: number; revenueInr: number }> = {
      INSTANT_IRON: { count: 0, revenueInr: 0 },
      WASH_IRON_COMBO: { count: 0, revenueInr: 0 },
      ONLY_WASH: { count: 0, revenueInr: 0 },
      ONLY_IRON: { count: 0, revenueInr: 0 },
    };
    const areaMap: Record<string, { count: number; revenueInr: number }> = {};

    for (const o of todayOrders) {
      const isPaid = !['PAYMENT_PENDING', 'CANCELLED', 'REFUNDED'].includes(o.status);
      if (serviceMixMap[o.serviceType]) {
        serviceMixMap[o.serviceType].count += 1;
        if (isPaid) serviceMixMap[o.serviceType].revenueInr += o.finalAmountInr;
      }
      const area = o.address?.areaName || 'Other';
      if (!areaMap[area]) areaMap[area] = { count: 0, revenueInr: 0 };
      areaMap[area].count += 1;
      if (isPaid) areaMap[area].revenueInr += o.finalAmountInr;
    }

    // 7-day trend
    const trendMap = new Map<string, { date: string; orders: number; revenueInr: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(startOfToday.getTime() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      trendMap.set(d, { date: d, orders: 0, revenueInr: 0 });
    }
    for (const o of last7DaysOrders) {
      const d = o.createdAt.toISOString().slice(0, 10);
      const entry = trendMap.get(d);
      if (entry) {
        entry.orders += 1;
        if (!['PAYMENT_PENDING', 'CANCELLED', 'REFUNDED'].includes(o.status)) {
          entry.revenueInr += o.finalAmountInr;
        }
      }
    }

    const summary = {
      totalOrdersToday: todayOrders.length,
      requestedOrders: todayOrders.filter((o) =>
        ['PAYMENT_PENDING', 'CONFIRMED', 'AWAITING_ASSIGNMENT'].includes(o.status),
      ).length,
      assignedOrders: todayOrders.filter((o) => o.status === 'ASSIGNED').length,
      ongoingOrders: todayOrders.filter((o) =>
        ['EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'].includes(o.status),
      ).length,
      completedOrders: todayOrders.filter((o) => o.status === 'COMPLETED').length,
      incompleteOrders: todayOrders.filter((o) =>
        ['INCOMPLETE', 'CUSTOMER_UNAVAILABLE'].includes(o.status),
      ).length,
      cancelledOrders: todayOrders.filter((o) => o.status === 'CANCELLED').length,
      instantIronOrders: todayOrders.filter((o) => o.serviceType === 'INSTANT_IRON').length,
      todaysRevenueInr: todayOrders
        .filter((o) => !['PAYMENT_PENDING', 'CANCELLED', 'REFUNDED'].includes(o.status))
        .reduce((sum, o) => sum + o.finalAmountInr, 0),
      pendingRefunds,
      activePairs: pairsToday.length,
      availableEmployees,
      awaitingAssignment: todayOrders.filter((o) => o.status === 'AWAITING_ASSIGNMENT').length,
      delayedOrders: todayOrders.filter((o) => (o.etaMinutes ?? 0) > 30).length,
      openComplaints: openComplaintsList.length,
      openIssues: openIssuesList.length,
      mapsStatus: mapsAdapter.status(),
      serviceMix: Object.entries(serviceMixMap).map(([serviceType, stats]) => ({
        serviceType,
        ...stats,
      })),
      areaBreakdown: Object.entries(areaMap)
        .map(([areaName, stats]) => ({ areaName, ...stats }))
        .sort((a, b) => b.count - a.count),
      last7DaysTrend: Array.from(trendMap.values()),
      pairUtilization: pairsToday.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        currentLoad: p.currentLoad,
        maxDailyCapacity: p.maxDailyCapacity,
        driverName: p.driver.user.name,
        washerName: p.washer.user.name,
      })),
      actionQueues: {
        awaitingAssignment: awaitingAssignmentList,
        openComplaints: openComplaintsList,
        openIssues: openIssuesList,
      },
    };

    res.json({ summary });
  } catch (err) {
    next(err);
  }
});

// 2. Orders Management
adminRouter.get('/orders', async (req, res, next) => {
  try {
    const { status, serviceType, date } = req.query as Record<string, string | undefined>;
    const orders = await prisma.order.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(serviceType ? { serviceType } : {}),
        ...(date ? { scheduledDate: date } : {}),
      },
      include: {
        customer: { include: { user: { select: { name: true, phone: true } } } },
        address: true,
        pair: {
          include: {
            driver: { include: { user: { select: { name: true } } } },
            washer: { include: { user: { select: { name: true } } } },
          },
        },
        payments: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/orders/:id', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        customer: { include: { user: true } },
        address: true,
        items: true,
        revisions: true,
        assignments: { include: { pair: true } },
        statusHistory: { orderBy: { createdAt: 'asc' } },
        payments: true,
        refunds: true,
        complaints: true,
        employeeIssues: true,
        reviews: true,
        pair: {
          include: {
            driver: { include: { user: { select: { name: true, phone: true } } } },
            washer: { include: { user: { select: { name: true, phone: true } } } },
          },
        },
      },
    });
    if (!order) throw new NotFoundError('Order not found');
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

const assignPairSchema = z.object({
  pairId: z.string().min(1),
  reason: z.string().min(2).max(300).optional(),
  overrideUnavailable: z.boolean().optional(),
  overrideCapacity: z.boolean().optional(),
  overrideCooldown: z.boolean().optional(),
  overrideServiceDate: z.boolean().optional(),
  overrideServiceArea: z.boolean().optional(),
  overrideReservation: z.boolean().optional(),
});

adminRouter.post('/orders/:id/assign', validateBody(assignPairSchema), async (req, res, next) => {
  try {
    const result = await assignPairToOrder({
      orderId: String(req.params.id),
      pairId: req.body.pairId,
      assignedByAdminId: req.user!.id,
      reason: req.body.reason,
      ipAddress: req.ip,
      overrideUnavailable: req.body.overrideUnavailable,
      overrideCapacity: req.body.overrideCapacity,
      overrideCooldown: req.body.overrideCooldown,
      overrideServiceDate: req.body.overrideServiceDate,
      overrideServiceArea: req.body.overrideServiceArea,
      overrideReservation: req.body.overrideReservation,
    });

    res.json({
      assigned: true,
      pairId: result.pairId,
      changed: result.changed,
      overridesApplied: result.overridesApplied,
    });
  } catch (err) {
    next(err);
  }
});

const statusOverrideSchema = z.object({
  toStatus: z.string().min(2),
  reason: z.string().min(3).max(500),
});

adminRouter.post('/orders/:id/status-override', validateBody(statusOverrideSchema), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: String(req.params.id) } });
    if (!order) throw new NotFoundError('Order not found');

    const updated = await transitionOrderStatus({
      orderId: order.id,
      toStatus: req.body.toStatus as OrderStatus,
      changedByUserId: req.user!.id,
      changedByRole: 'ADMIN',
      reason: req.body.reason,
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'ADMIN_STATUS_OVERRIDE',
      entityType: 'Order',
      entityId: order.id,
      fieldChanged: 'status',
      previousValue: order.status,
      newValue: req.body.toStatus,
      reason: req.body.reason,
      ipAddress: req.ip,
    });

    res.json({ order: updated });
  } catch (err) {
    next(err);
  }
});

// 3. Employees Management
adminRouter.get('/employees', async (_req, res, next) => {
  try {
    const employees = await prisma.employeeProfile.findMany({
      include: { user: { select: { id: true, name: true, phone: true, email: true, isActive: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ employees });
  } catch (err) {
    next(err);
  }
});

const createEmployeeSchema = z.object({
  name: z.string().min(2).max(80),
  phone: z.string().min(10).max(16),
  password: z.string().min(6),
  roleType: z.enum(['DRIVER', 'WASHER']),
  employeeCode: z.string().min(3).max(20),
  vehicleInfo: z.string().max(100).optional(),
  emergencyContact: z.string().max(30).optional(),
});

adminRouter.post('/employees', validateBody(createEmployeeSchema), async (req, res, next) => {
  try {
    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const user = await prisma.user.create({
      data: {
        name: req.body.name,
        phone: req.body.phone,
        passwordHash,
        role: req.body.roleType,
        employeeProfile: {
          create: {
            employeeCode: req.body.employeeCode,
            roleType: req.body.roleType,
            status: 'AVAILABLE',
            vehicleInfo: req.body.vehicleInfo ?? null,
            emergencyContact: req.body.emergencyContact ?? null,
          },
        },
      },
      include: { employeeProfile: true },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'CREATE_EMPLOYEE',
      entityType: 'EmployeeProfile',
      entityId: user.employeeProfile!.id,
      newValue: { name: user.name, roleType: req.body.roleType },
    });

    res.status(201).json({ employee: user });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/employees/:id/status', async (req, res, next) => {
  try {
    const { status, isActive, locationSharingEnabled, reason } = req.body as {
      status?: string;
      isActive?: boolean;
      locationSharingEnabled?: boolean;
      reason?: string;
    };
    const emp = await prisma.employeeProfile.findUnique({ where: { id: req.params.id } });
    if (!emp) throw new NotFoundError('Employee not found');

    if (status && !Object.values(EMPLOYEE_STATUSES).includes(status as never)) {
      throw new BadRequestError('Invalid employee status');
    }

    const updated = await prisma.employeeProfile.update({
      where: { id: emp.id },
      data: {
        ...(status ? { status } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
        ...(locationSharingEnabled !== undefined ? { locationSharingEnabled } : {}),
      },
    });

    if (isActive !== undefined) {
      await prisma.user.update({ where: { id: emp.userId }, data: { isActive } });
    }

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'UPDATE_EMPLOYEE_STATUS',
      entityType: 'EmployeeProfile',
      entityId: emp.id,
      previousValue: { status: emp.status, isActive: emp.isActive },
      newValue: { status: updated.status, isActive: updated.isActive },
      reason: reason ?? 'Admin update',
    });

    res.json({ employee: updated });
  } catch (err) {
    next(err);
  }
});

// 4. Pair Management
adminRouter.get('/pairs', async (req, res, next) => {
  try {
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const pairs = await prisma.driverWasherPair.findMany({
      where: { serviceDate: date },
      include: {
        driver: { include: { user: { select: { name: true, phone: true } } } },
        washer: { include: { user: { select: { name: true, phone: true } } } },
      },
    });
    res.json({ date, pairs });
  } catch (err) {
    next(err);
  }
});

const createPairSchema = z.object({
  name: z.string().min(2).max(80),
  driverId: z.string().min(1),
  washerId: z.string().min(1),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  maxDailyCapacity: z.number().int().min(1).max(30).default(8),
});

adminRouter.post('/pairs', validateBody(createPairSchema), async (req, res, next) => {
  try {
    const serviceDate = req.body.serviceDate || new Date().toISOString().slice(0, 10);
    const [driver, washer] = await Promise.all([
      prisma.employeeProfile.findUnique({ where: { id: req.body.driverId } }),
      prisma.employeeProfile.findUnique({ where: { id: req.body.washerId } }),
    ]);

    if (!driver || driver.roleType !== 'DRIVER' || !driver.isActive) {
      throw new BadRequestError('Valid active driver required');
    }
    if (!washer || washer.roleType !== 'WASHER' || !washer.isActive) {
      throw new BadRequestError('Valid active washer required');
    }

    const conflict = await prisma.driverWasherPair.findFirst({
      where: {
        serviceDate,
        isActive: true,
        OR: [{ driverId: driver.id }, { washerId: washer.id }],
      },
    });
    if (conflict) {
      throw new ConflictError('Driver or Washer is already assigned to an active pair on this date');
    }

    const pair = await prisma.driverWasherPair.create({
      data: {
        name: req.body.name,
        driverId: driver.id,
        washerId: washer.id,
        serviceDate,
        maxDailyCapacity: req.body.maxDailyCapacity,
      },
    });
    res.status(201).json({ pair });
  } catch (err) {
    next(err);
  }
});

// 5. Attendance
adminRouter.get('/attendance', async (req, res, next) => {
  try {
    const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
    const records = await prisma.employeeAttendance.findMany({
      where: { date },
      include: { employee: { include: { user: { select: { name: true, role: true } } } } },
    });
    res.json({ date, attendance: records });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/attendance', async (req, res, next) => {
  try {
    const { employeeId, date, status, notes } = req.body as {
      employeeId: string;
      date: string;
      status: string;
      notes?: string;
    };
    const record = await prisma.employeeAttendance.upsert({
      where: { employeeId_date: { employeeId, date } },
      update: { status, confirmedByAdminId: req.user!.id, confirmedAt: new Date(), notes },
      create: {
        employeeId,
        date,
        status,
        confirmedByAdminId: req.user!.id,
        confirmedAt: new Date(),
        notes,
      },
    });
    res.json({ attendance: record });
  } catch (err) {
    next(err);
  }
});

// 6. Customers, Reviews, Complaints, Issues, Refunds
adminRouter.get('/customers', async (_req, res, next) => {
  try {
    const customers = await prisma.customerProfile.findMany({
      include: {
        user: { select: { id: true, name: true, phone: true, email: true, isActive: true, createdAt: true } },
        _count: { select: { orders: true, complaints: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ customers });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/reviews', async (_req, res, next) => {
  try {
    const reviews = await prisma.customerReview.findMany({
      include: {
        order: { select: { orderNumber: true, serviceType: true } },
        customer: { include: { user: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/complaints', async (_req, res, next) => {
  try {
    const complaints = await prisma.complaint.findMany({
      include: {
        order: { select: { orderNumber: true, serviceType: true, finalAmountInr: true } },
        customer: { include: { user: { select: { name: true, phone: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ complaints });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/complaints/:id', async (req, res, next) => {
  try {
    const { status, adminDecision, resolutionNotes } = req.body as {
      status: string;
      adminDecision?: string;
      resolutionNotes?: string;
    };
    const updated = await prisma.complaint.update({
      where: { id: req.params.id },
      data: {
        status,
        adminDecision: adminDecision ?? null,
        resolutionNotes: resolutionNotes ?? null,
        resolvedByAdminId: req.user!.id,
        resolvedAt: status === 'RESOLVED' || status === 'REJECTED' ? new Date() : null,
      },
    });
    res.json({ complaint: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/issues', async (_req, res, next) => {
  try {
    const issues = await prisma.employeeIssue.findMany({
      include: {
        employee: { include: { user: { select: { name: true, role: true } } } },
        order: { select: { orderNumber: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ issues });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/payments-refunds', async (_req, res, next) => {
  try {
    const [payments, refunds] = await Promise.all([
      prisma.payment.findMany({
        include: { order: { select: { orderNumber: true, serviceType: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.refund.findMany({
        include: { order: { select: { orderNumber: true, serviceType: true } } },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    res.json({ payments, refunds });
  } catch (err) {
    next(err);
  }
});

const initiateRefundSchema = z.object({
  orderId: z.string().min(1),
  category: z.enum([
    'CANCELLATION',
    'WASH_DAMAGE',
    'IRON_DAMAGE',
    'POOR_QUALITY',
    'LOST_CLOTHES',
    'ADMIN_OVERRIDE',
  ]),
  amountInr: z.number().int().positive().optional(),
  reason: z.string().min(2).max(500),
  damageWashInr: z.number().int().nonnegative().optional(),
  damageIronInr: z.number().int().nonnegative().optional(),
});

adminRouter.post('/refunds/initiate', validateBody(initiateRefundSchema), async (req, res, next) => {
  try {
    const { orderId, category, amountInr, reason, damageWashInr, damageIronInr } = req.body as z.infer<
      typeof initiateRefundSchema
    >;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        payments: { where: { status: 'CAPTURED' }, take: 1 },
      },
    });
    if (!order || !order.payments[0]) {
      throw new NotFoundError('Captured payment not found for this order');
    }

    const payment = order.payments[0];

    let finalRefundInr = amountInr ?? 0;
    if (category === 'WASH_DAMAGE' || category === 'IRON_DAMAGE') {
      finalRefundInr = calculateDamageCompensation({
        serviceType: order.serviceType,
        damageType: category,
        washComponentInr: damageWashInr ?? order.serviceSubtotalInr,
        ironComponentInr: damageIronInr ?? 0,
        comboDiscountInr: order.comboDiscountInr,
      });
    }

    const alreadyCommitted = await prisma.refund.aggregate({
      where: {
        paymentId: payment.id,
        status: { in: [...COMMITTED_REFUND_STATUSES] },
      },
      _sum: { amountInr: true },
    });

    const amountCheck = validateRefundAmount({
      amountInr: finalRefundInr,
      paymentAmountInr: payment.amountInr,
      alreadyCommittedInr: alreadyCommitted._sum.amountInr ?? 0,
    });
    if (!amountCheck.valid) {
      throw new BadRequestError(
        amountCheck.reason ?? 'Refund amount is invalid.',
        'REFUND_AMOUNT_INVALID',
        { remainingInr: amountCheck.remainingInr },
      );
    }

    const refund = await prisma.refund.create({
      data: {
        orderId: order.id,
        paymentId: payment.id,
        initiatedByUserId: req.user!.id,
        approvedByAdminId: req.user!.id,
        amountInr: finalRefundInr,
        reason,
        category,
        status: 'APPROVED',
      },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'ADMIN_INITIATE_REFUND',
      entityType: 'Refund',
      entityId: refund.id,
      newValue: { amountInr: finalRefundInr, category },
      reason,
      ipAddress: req.ip,
    });

    res.status(201).json({ refund });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/refunds/:id/execute', async (req, res, next) => {
  try {
    const result = await executeRefund({
      refundId: String(req.params.id),
      actorUserId: req.user!.id,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const transitionRefundSchema = z.object({
  status: z.enum(['REQUESTED', 'PENDING', 'APPROVED', 'FAILED', 'REJECTED']),
  notes: z.string().max(500).optional(),
});

adminRouter.patch('/refunds/:id/status', validateBody(transitionRefundSchema), async (req, res, next) => {
  try {
    const refund = await transitionRefundStatus({
      refundId: String(req.params.id),
      toStatus: req.body.status,
      actorUserId: req.user!.id,
      notes: req.body.notes,
      ipAddress: req.ip,
    });
    res.json({ refund });
  } catch (err) {
    next(err);
  }
});

// 7. Pricing, Service Areas, Slots, Map, Audit Logs, Settings
adminRouter.get('/pricing', async (_req, res, next) => {
  try {
    const [garments, configs, resolvedConfig] = await Promise.all([
      prisma.garmentCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.pricingConfiguration.findMany(),
      getPricingConfig(),
    ]);
    res.json({
      garments,
      configs,
      // Resolved values (stored rows merged over defaults) so the admin UI can
      // display the policy that actually applies instead of guessing.
      resolvedConfig,
      policyWindowReconciliation: POLICY_WINDOW_RECONCILIATION,
      unresolvedDecisions: UNRESOLVED_OWNER_DECISIONS,
    });
  } catch (err) {
    next(err);
  }
});

const updateGarmentPricingSchema = z.object({
  ironPriceInr: z.number().int().min(0).max(100000).optional(),
  washPriceInr: z.number().int().min(0).max(100000).optional(),
  handWashPriceInr: z.number().int().min(0).max(100000).nullable().optional(),
  isActive: z.boolean().optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});

const updatePricingConfigSchema = z.object({
  value: z.unknown(),
  reason: z.string().trim().min(1).max(500).optional(),
});

const KNOWN_PRICING_KEYS = new Set(Object.keys(DEFAULT_PRICING_CONFIG));

async function countGarmentsMissingHandWashPrice(): Promise<number> {
  return prisma.garmentCategory.count({
    where: {
      isActive: true,
      isExcluded: false,
      OR: [{ handWashPriceInr: null }, { handWashPriceInr: { lte: 0 } }],
    },
  });
}

adminRouter.patch('/pricing/garments/:id', validateBody(updateGarmentPricingSchema), async (req, res, next) => {
  try {
    const { ironPriceInr, washPriceInr, handWashPriceInr, isActive, reason } = req.body as z.infer<
      typeof updateGarmentPricingSchema
    >;
    const prev = await prisma.garmentCategory.findUnique({ where: { id: String(req.params.id) } });
    if (!prev) throw new NotFoundError('Garment not found');

    if (handWashPriceInr === null && prev.handWashPriceInr !== null) {
      const config = await getPricingConfig();
      if (config.handWashEnabled) {
        throw new BadRequestError(
          'Hand wash is enabled, so a hand-wash price cannot be removed. Disable hand wash first.',
          'HAND_WASH_ENABLED_REQUIRES_PRICES',
        );
      }
    }

    const updated = await prisma.garmentCategory.update({
      where: { id: prev.id },
      data: {
        ...(ironPriceInr !== undefined ? { ironPriceInr } : {}),
        ...(washPriceInr !== undefined ? { washPriceInr } : {}),
        ...(handWashPriceInr !== undefined ? { handWashPriceInr } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
      },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'UPDATE_GARMENT_PRICE',
      entityType: 'GarmentCategory',
      entityId: prev.id,
      previousValue: { iron: prev.ironPriceInr, wash: prev.washPriceInr, handWash: prev.handWashPriceInr },
      newValue: { iron: updated.ironPriceInr, wash: updated.washPriceInr, handWash: updated.handWashPriceInr },
      reason: reason ?? 'Admin pricing update',
    });

    res.json({ garment: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/pricing/config/:key', validateBody(updatePricingConfigSchema), async (req, res, next) => {
  try {
    const { value, reason } = req.body as z.infer<typeof updatePricingConfigSchema>;
    const key = String(req.params.key);

    if (!KNOWN_PRICING_KEYS.has(key)) {
      throw new BadRequestError(`Unknown pricing configuration key: ${key}`, 'UNKNOWN_PRICING_KEY');
    }

    if (key === 'handWashEnabled') {
      if (typeof value !== 'boolean') {
        throw new BadRequestError('handWashEnabled must be a boolean', 'INVALID_PRICING_VALUE');
      }
      if (value) {
        const missing = await countGarmentsMissingHandWashPrice();
        if (missing > 0) {
          throw new BadRequestError(
            `Hand wash cannot be enabled until every active garment has a positive hand-wash price (${missing} missing).`,
            'HAND_WASH_PRICES_MISSING',
          );
        }
      }
    }

    const updated = await prisma.pricingConfiguration.upsert({
      where: { key },
      update: { valueJson: JSON.stringify(value), updatedByAdminId: req.user!.id },
      create: { key, valueJson: JSON.stringify(value), updatedByAdminId: req.user!.id },
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'UPDATE_PRICING_CONFIG',
      entityType: 'PricingConfiguration',
      entityId: updated.id,
      fieldChanged: key,
      newValue: value,
      reason: reason ?? 'Admin config update',
    });

    res.json({ config: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/service-areas', async (_req, res, next) => {
  try {
    const areas = await prisma.serviceArea.findMany({ orderBy: { name: 'asc' } });
    res.json({ serviceAreas: areas });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/service-areas/:id', async (req, res, next) => {
  try {
    const { isEnabled, pincodes, notes } = req.body as {
      isEnabled?: boolean;
      pincodes?: string[];
      notes?: string;
    };
    const updated = await prisma.serviceArea.update({
      where: { id: req.params.id },
      data: {
        ...(isEnabled !== undefined ? { isEnabled } : {}),
        ...(pincodes ? { pincodesJson: JSON.stringify(pincodes) } : {}),
        ...(notes !== undefined ? { notes } : {}),
      },
    });
    res.json({ serviceArea: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/slots', async (_req, res, next) => {
  try {
    const slots = await prisma.timeSlot.findMany({ orderBy: { startTime: 'asc' } });
    res.json({ slots });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/slots/:id', async (req, res, next) => {
  try {
    const { maxCapacity, isActive, isBreak } = req.body as {
      maxCapacity?: number;
      isActive?: boolean;
      isBreak?: boolean;
    };
    const updated = await prisma.timeSlot.update({
      where: { id: req.params.id },
      data: {
        ...(maxCapacity !== undefined ? { maxCapacity } : {}),
        ...(isActive !== undefined ? { isActive } : {}),
        ...(isBreak !== undefined ? { isBreak } : {}),
      },
    });
    res.json({ slot: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/map-overview', async (_req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [pairs, activeOrders] = await Promise.all([
      prisma.driverWasherPair.findMany({
        where: { serviceDate: today, isActive: true },
        include: {
          driver: { include: { user: { select: { name: true } } } },
          washer: { include: { user: { select: { name: true } } } },
        },
      }),
      prisma.order.findMany({
        where: { status: { in: ['ASSIGNED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS'] } },
        include: { address: true },
      }),
    ]);

    res.json({
      mapsStatus: mapsAdapter.status(),
      pairs,
      activeOrders,
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/audit-logs', async (_req, res, next) => {
  try {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { name: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/settings', async (_req, res, next) => {
  try {
    const settings = await prisma.adminConfiguration.findMany();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

adminRouter.put('/settings/:key', async (req, res, next) => {
  try {
    const { value, description } = req.body as { value: unknown; description?: string };
    const setting = await prisma.adminConfiguration.upsert({
      where: { key: req.params.key },
      update: { valueJson: JSON.stringify(value), updatedByAdminId: req.user!.id },
      create: {
        key: req.params.key,
        valueJson: JSON.stringify(value),
        description: description ?? null,
        updatedByAdminId: req.user!.id,
      },
    });
    res.json({ setting });
  } catch (err) {
    next(err);
  }
});

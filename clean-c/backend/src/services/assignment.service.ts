import { prisma } from '../lib/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { transitionOrderStatus } from './orderStateMachine.service';
import { recordAuditLog } from '../lib/audit';
import { sendNotification } from '../adapters/notification.adapter';
import { logger } from '../lib/logger';
import type { OrderStatus } from '../config/constants';

/** Statuses from which a pair may be (re)assigned. */
const ASSIGNABLE_STATUSES: readonly string[] = [
  'CONFIRMED',
  'AWAITING_ASSIGNMENT',
  'ASSIGNED',
];

export interface AssignPairInput {
  orderId: string;
  pairId: string;
  assignedByAdminId: string;
  reason?: string;
  ipAddress?: string | null;
  /** Bypass pair/employee availability status (existing admin escape hatch). */
  overrideUnavailable?: boolean;
  /** Bypass the pair's daily capacity ceiling. */
  overrideCapacity?: boolean;
  /** Bypass an active pair cooldown. */
  overrideCooldown?: boolean;
  /** Bypass a service-date mismatch between the order and the pair. */
  overrideServiceDate?: boolean;
  /** Bypass a disabled service area on the order's address. */
  overrideServiceArea?: boolean;
  /** Bypass another customer's live Instant Iron reservation. */
  overrideReservation?: boolean;
}

export interface AssignPairResult {
  orderId: string;
  pairId: string;
  /** False when the pair was already actively assigned (idempotent replay). */
  changed: boolean;
  previousPairId: string | null;
  overridesApplied: string[];
}

/**
 * Assigns a driver/washer pair to an order atomically.
 *
 * Enforces the rules that matter for correctness: the pair must serve the
 * order's service date, must have spare daily capacity, must not be cooling
 * down, must not be held by another customer's reservation, and the order's
 * service area must be enabled. Each bypass is explicit and audited.
 */
export async function assignPairToOrder(input: AssignPairInput): Promise<AssignPairResult> {
  const overrides = collectOverrides(input);
  if (overrides.length > 0 && !input.reason) {
    throw new BadRequestError(
      'A reason is required when overriding an assignment rule',
      'OVERRIDE_REASON_REQUIRED',
      { overrides },
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: input.orderId },
      include: {
        address: { include: { serviceArea: true } },
        customer: { select: { userId: true } },
      },
    });
    if (!order) throw new NotFoundError('Order not found');

    if (!ASSIGNABLE_STATUSES.includes(order.status)) {
      throw new BadRequestError(
        `Order in status ${order.status} cannot be assigned`,
        'ORDER_NOT_ASSIGNABLE',
        { status: order.status },
      );
    }

    if (order.isCancelled) {
      throw new BadRequestError('Cancelled orders cannot be assigned', 'ORDER_CANCELLED');
    }

    const pair = await tx.driverWasherPair.findUnique({
      where: { id: input.pairId },
      include: {
        driver: { select: { status: true } },
        washer: { select: { status: true } },
      },
    });
    if (!pair || !pair.isActive) throw new NotFoundError('Active pair not found');

    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const serviceDate =
      order.serviceType === 'INSTANT_IRON' ? today : order.scheduledDate;

    if (!serviceDate) {
      throw new BadRequestError(
        'Order has no scheduled date to match a pair against',
        'ORDER_SERVICE_DATE_MISSING',
      );
    }

    if (pair.serviceDate !== serviceDate && !input.overrideServiceDate) {
      throw new ConflictError(
        'Selected pair is not rostered for this order’s service date',
        'PAIR_SERVICE_DATE_MISMATCH',
        { orderServiceDate: serviceDate, pairServiceDate: pair.serviceDate },
      );
    }

    if (order.address.serviceArea && !order.address.serviceArea.isEnabled && !input.overrideServiceArea) {
      throw new BadRequestError(
        'The order address is in a disabled service area',
        'SERVICE_AREA_DISABLED',
      );
    }

    const pairUnavailable =
      pair.status !== 'AVAILABLE' ||
      pair.driver.status !== 'AVAILABLE' ||
      pair.washer.status !== 'AVAILABLE';
    if (pairUnavailable && !input.overrideUnavailable) {
      throw new ConflictError(
        'Cannot assign an unavailable pair/employee without explicit admin override.',
        'PAIR_UNAVAILABLE',
        { pairStatus: pair.status, driverStatus: pair.driver.status, washerStatus: pair.washer.status },
      );
    }

    if (pair.cooldownUntil && pair.cooldownUntil > now && !input.overrideCooldown) {
      throw new ConflictError(
        'Selected pair is in its post-job cooldown window',
        'PAIR_IN_COOLDOWN',
        { cooldownUntil: pair.cooldownUntil },
      );
    }

    const reservationHeldByAnotherCustomer =
      pair.reservedUntil !== null &&
      pair.reservedUntil > now &&
      order.pairId !== pair.id;
    if (reservationHeldByAnotherCustomer && !input.overrideReservation) {
      throw new ConflictError(
        'Selected pair is reserved by another customer',
        'PAIR_RESERVED',
        { reservedUntil: pair.reservedUntil },
      );
    }

    const existingActive = await tx.orderAssignment.findFirst({
      where: { orderId: order.id, pairId: pair.id, isActive: true },
    });

    if (existingActive && order.pairId === pair.id) {
      return {
        orderId: order.id,
        pairId: pair.id,
        changed: false,
        previousPairId: order.pairId,
        overridesApplied: overrides,
      } satisfies AssignPairResult;
    }

    if (pair.currentLoad >= pair.maxDailyCapacity && !input.overrideCapacity) {
      throw new ConflictError(
        'Selected pair has reached its daily capacity',
        'PAIR_AT_CAPACITY',
        { currentLoad: pair.currentLoad, maxDailyCapacity: pair.maxDailyCapacity },
      );
    }

    // Claim capacity atomically. The conditional update is what stops two
    // concurrent assignments from both consuming the last slot.
    const capacityClaim = await tx.driverWasherPair.updateMany({
      where: {
        id: pair.id,
        isActive: true,
        ...(input.overrideCapacity ? {} : { currentLoad: { lt: pair.maxDailyCapacity } }),
      },
      data: {
        currentLoad: { increment: 1 },
        // A fulfilled reservation is no longer a hold.
        reservedUntil: null,
        reservedBySessionKey: null,
      },
    });

    if (capacityClaim.count === 0) {
      throw new ConflictError(
        'Selected pair has reached its daily capacity',
        'PAIR_AT_CAPACITY',
        { currentLoad: pair.currentLoad, maxDailyCapacity: pair.maxDailyCapacity },
      );
    }

    const previousPairId = order.pairId && order.pairId !== pair.id ? order.pairId : null;

    await tx.orderAssignment.updateMany({
      where: { orderId: order.id, isActive: true },
      data: {
        isActive: false,
        unassignedAt: now,
        unassignedReason: input.reason ?? 'Reassigned by admin',
      },
    });

    if (previousPairId) {
      await tx.driverWasherPair.updateMany({
        where: { id: previousPairId, currentLoad: { gt: 0 } },
        data: { currentLoad: { decrement: 1 } },
      });
    }

    await tx.orderAssignment.create({
      data: {
        orderId: order.id,
        pairId: pair.id,
        assignedByAdminId: input.assignedByAdminId,
        isAutoAssigned: false,
        isActive: true,
      },
    });

    await tx.order.update({
      where: { id: order.id },
      data: { pairId: pair.id, reservationExpiresAt: null },
    });

    if (order.status === 'CONFIRMED' || order.status === 'AWAITING_ASSIGNMENT') {
      await transitionOrderStatus(
        {
          orderId: order.id,
          toStatus: 'ASSIGNED' as OrderStatus,
          changedByUserId: input.assignedByAdminId,
          changedByRole: 'ADMIN',
          reason: input.reason ?? 'Assigned by admin',
          metadata: overrides.length > 0 ? { overrides } : undefined,
        },
        tx,
      );
    }

    await recordAuditLog(
      {
        actorUserId: input.assignedByAdminId,
        actorRole: 'ADMIN',
        action: 'ORDER_PAIR_ASSIGN',
        entityType: 'Order',
        entityId: order.id,
        fieldChanged: 'pairId',
        previousValue: previousPairId,
        newValue: pair.id,
        reason: input.reason ?? 'Admin pair assignment',
        ipAddress: input.ipAddress ?? null,
      },
      tx,
    );

    return {
      orderId: order.id,
      pairId: pair.id,
      changed: true,
      previousPairId,
      overridesApplied: overrides,
    } satisfies AssignPairResult;
  });

  if (result.changed) {
    await notifyAssignment(result.orderId, input.pairId).catch((err) => {
      logger.warn('Pair-assigned notification failed', { orderId: result.orderId, error: String(err) });
    });
  }

  return result;
}

function collectOverrides(input: AssignPairInput): string[] {
  const flags: Array<[keyof AssignPairInput, string]> = [
    ['overrideUnavailable', 'PAIR_UNAVAILABLE'],
    ['overrideCapacity', 'PAIR_AT_CAPACITY'],
    ['overrideCooldown', 'PAIR_IN_COOLDOWN'],
    ['overrideServiceDate', 'PAIR_SERVICE_DATE_MISMATCH'],
    ['overrideServiceArea', 'SERVICE_AREA_DISABLED'],
    ['overrideReservation', 'PAIR_RESERVED'],
  ];
  return flags.filter(([key]) => input[key] === true).map(([, code]) => code);
}

async function notifyAssignment(orderId: string, pairId: string): Promise<void> {
  const [order, pair] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      include: { customer: { select: { userId: true } } },
    }),
    prisma.driverWasherPair.findUnique({
      where: { id: pairId },
      select: { name: true },
    }),
  ]);

  if (!order || !pair) return;

  await sendNotification({
    userId: order.customer.userId,
    title: 'Team Assigned',
    message: `${pair.name} has been assigned to your order ${order.orderNumber}.`,
    type: 'PAIR_ASSIGNED',
    relatedOrderId: order.id,
  });
}

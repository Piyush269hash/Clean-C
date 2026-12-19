import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { assignPairToOrder } from '../src/services/assignment.service';

const CUSTOMER_PHONE = '+919876543210';

let customerId = '';
let addressId = '';
let driverId = '';
let washerId = '';
let adminUserId = '';

let disabledAreaId = '';
let disabledAddressId = '';

const createdOrderIds: string[] = [];
const createdPairIds: string[] = [];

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

async function createOrder(overrides: Record<string, unknown> = {}) {
  const order = await prisma.order.create({
    data: {
      orderNumber: unique('TEST-ASSIGN'),
      customerId,
      addressId,
      serviceType: 'ONLY_IRON',
      washingMethod: 'NONE',
      status: 'CONFIRMED',
      scheduledDate: isoDate(),
      totalGarmentCount: 1,
      serviceSubtotalInr: 11,
      finalAmountInr: 11,
      ...overrides,
    },
  });
  createdOrderIds.push(order.id);
  return order;
}

async function createPair(overrides: Record<string, unknown> = {}) {
  const pair = await prisma.driverWasherPair.create({
    data: {
      name: unique('TEST-PAIR'),
      driverId,
      washerId,
      serviceDate: isoDate(),
      isActive: true,
      status: 'AVAILABLE',
      maxDailyCapacity: 8,
      currentLoad: 0,
      ...overrides,
    },
  });
  createdPairIds.push(pair.id);
  return pair;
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

  const address = await prisma.address.findFirst({
    where: { customerId, deletedAt: null },
  });
  if (!address) throw new Error('Seeded customer address missing');
  addressId = address.id;

  const driver = await prisma.employeeProfile.findFirst({ where: { roleType: 'DRIVER', isActive: true } });
  const washer = await prisma.employeeProfile.findFirst({ where: { roleType: 'WASHER', isActive: true } });
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
  if (!driver || !washer || !admin) throw new Error('Seeded staff missing');
  driverId = driver.id;
  washerId = washer.id;
  adminUserId = admin.id;

  // An address in an explicitly disabled service area, for the area check.
  const disabledArea = await prisma.serviceArea.create({
    data: {
      name: unique('TEST-DISABLED-AREA'),
      pincodesJson: JSON.stringify(['999999']),
      isEnabled: false,
    },
  });
  disabledAreaId = disabledArea.id;

  const disabledAddress = await prisma.address.create({
    data: {
      customerId,
      label: 'Disabled Area',
      line1: '1 Test Road',
      areaName: 'Test Area',
      pincode: '999999',
      serviceAreaId: disabledArea.id,
    },
  });
  disabledAddressId = disabledAddress.id;
});

afterAll(async () => {
  if (createdOrderIds.length > 0) {
    const scope = { in: createdOrderIds };
    await prisma.notification.deleteMany({ where: { relatedOrderId: scope } });
    await prisma.orderAssignment.deleteMany({ where: { orderId: scope } });
    await prisma.orderStatusHistory.deleteMany({ where: { orderId: scope } });
    await prisma.auditLog.deleteMany({ where: { entityId: scope } });
    await prisma.order.deleteMany({ where: { id: scope } });
  }
  if (createdPairIds.length > 0) {
    await prisma.driverWasherPair.deleteMany({ where: { id: { in: createdPairIds } } });
  }
  if (disabledAddressId) await prisma.address.delete({ where: { id: disabledAddressId } });
  if (disabledAreaId) await prisma.serviceArea.delete({ where: { id: disabledAreaId } });
});

describe('Pair assignment rules', () => {
  it('rejects a pair rostered for a different service date', async () => {
    const order = await createOrder({ scheduledDate: isoDate() });
    const pair = await createPair({ serviceDate: isoDate(1) });

    await expect(
      assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId }),
    ).rejects.toMatchObject({ code: 'PAIR_SERVICE_DATE_MISMATCH' });
  });

  it('rejects a pair that has reached its daily capacity', async () => {
    const order = await createOrder();
    const pair = await createPair({ maxDailyCapacity: 1, currentLoad: 1 });

    await expect(
      assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId }),
    ).rejects.toMatchObject({ code: 'PAIR_AT_CAPACITY' });
  });

  it('rejects a pair inside its cooldown window', async () => {
    const order = await createOrder();
    const pair = await createPair({ cooldownUntil: new Date(Date.now() + 10 * 60 * 1000) });

    await expect(
      assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId }),
    ).rejects.toMatchObject({ code: 'PAIR_IN_COOLDOWN' });
  });

  it('rejects an unavailable pair and allows an audited override with a reason', async () => {
    const order = await createOrder();
    const pair = await createPair({ status: 'BUSY' });

    await expect(
      assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId }),
    ).rejects.toMatchObject({ code: 'PAIR_UNAVAILABLE' });

    await expect(
      assignPairToOrder({
        orderId: order.id,
        pairId: pair.id,
        assignedByAdminId: adminUserId,
        overrideUnavailable: true,
      }),
    ).rejects.toMatchObject({ code: 'OVERRIDE_REASON_REQUIRED' });

    const result = await assignPairToOrder({
      orderId: order.id,
      pairId: pair.id,
      assignedByAdminId: adminUserId,
      overrideUnavailable: true,
      reason: 'Emergency cover approved by owner',
    });

    expect(result.changed).toBe(true);
    expect(result.overridesApplied).toContain('PAIR_UNAVAILABLE');

    const audit = await prisma.auditLog.findFirst({
      where: { entityId: order.id, action: 'ORDER_PAIR_ASSIGN' },
    });
    expect(audit).not.toBeNull();
  });

  it('rejects a disabled service area on the order address', async () => {
    const order = await createOrder({ addressId: disabledAddressId });
    const pair = await createPair();

    await expect(
      assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId }),
    ).rejects.toMatchObject({ code: 'SERVICE_AREA_DISABLED' });
  });

  it('rejects an order that is not in an assignable status', async () => {
    const order = await createOrder({ status: 'PAYMENT_PENDING' });
    const pair = await createPair();

    await expect(
      assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId }),
    ).rejects.toMatchObject({ code: 'ORDER_NOT_ASSIGNABLE' });
  });

  it('is idempotent when the same pair is assigned twice', async () => {
    const order = await createOrder();
    const pair = await createPair();

    const first = await assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId });
    const second = await assignPairToOrder({ orderId: order.id, pairId: pair.id, assignedByAdminId: adminUserId });

    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);

    const reloadedPair = await prisma.driverWasherPair.findUnique({ where: { id: pair.id } });
    expect(reloadedPair?.currentLoad).toBe(1);

    const activeAssignments = await prisma.orderAssignment.count({
      where: { orderId: order.id, isActive: true },
    });
    expect(activeAssignments).toBe(1);
  });

  it('releases the previous pair capacity when reassigned', async () => {
    const order = await createOrder();
    const firstPair = await createPair();
    const secondPair = await createPair();

    await assignPairToOrder({ orderId: order.id, pairId: firstPair.id, assignedByAdminId: adminUserId });
    const result = await assignPairToOrder({
      orderId: order.id,
      pairId: secondPair.id,
      assignedByAdminId: adminUserId,
      reason: 'Rebalanced workload',
    });

    expect(result.previousPairId).toBe(firstPair.id);

    const [firstReloaded, secondReloaded] = await Promise.all([
      prisma.driverWasherPair.findUnique({ where: { id: firstPair.id } }),
      prisma.driverWasherPair.findUnique({ where: { id: secondPair.id } }),
    ]);

    expect(firstReloaded?.currentLoad).toBe(0);
    expect(secondReloaded?.currentLoad).toBe(1);

    const active = await prisma.orderAssignment.findMany({
      where: { orderId: order.id, isActive: true },
    });
    expect(active).toHaveLength(1);
    expect(active[0].pairId).toBe(secondPair.id);
  });
});

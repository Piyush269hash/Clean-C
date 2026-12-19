import { prisma } from '../../src/lib/prisma';

/**
 * Integration tests run against the shared local dev database, and the seed
 * only upserts. Without a reset, every run leaves orders behind until today's
 * time slots hit capacity and order creation starts returning 400.
 *
 * Cleanup is scoped to the seeded customer account so unrelated manual data is
 * left alone.
 */
export async function resetCustomerTestData(customerPhone: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { phone: customerPhone },
    include: { customerProfile: true },
  });

  const customerId = user?.customerProfile?.id;
  if (!customerId) return;

  const orders = await prisma.order.findMany({
    where: { customerId },
    select: { id: true },
  });
  const orderIds = orders.map((order) => order.id);

  if (orderIds.length > 0) {
    const orderScope = { in: orderIds };

    // Delete dependents before the orders they point at (SQLite enforces FKs).
    await prisma.refund.deleteMany({ where: { orderId: orderScope } });
    await prisma.payment.deleteMany({ where: { orderId: orderScope } });
    await prisma.orderRevision.deleteMany({ where: { orderId: orderScope } });
    await prisma.customerReview.deleteMany({ where: { orderId: orderScope } });
    await prisma.complaint.deleteMany({ where: { orderId: orderScope } });
    await prisma.employeeIssue.deleteMany({ where: { orderId: orderScope } });
    await prisma.gpsLocationUpdate.deleteMany({ where: { orderId: orderScope } });
    await prisma.orderStatusHistory.deleteMany({ where: { orderId: orderScope } });
    await prisma.orderAssignment.deleteMany({ where: { orderId: orderScope } });
    await prisma.otpRecord.deleteMany({ where: { orderId: orderScope } });
    await prisma.orderItem.deleteMany({ where: { orderId: orderScope } });
    await prisma.notification.deleteMany({ where: { relatedOrderId: orderScope } });
    await prisma.order.deleteMany({ where: { id: orderScope } });
  }
}

/** Returns test pairs to a clean, assignable state. */
export async function resetTestPairs(): Promise<void> {
  await prisma.driverWasherPair.updateMany({
    data: {
      currentLoad: 0,
      reservedUntil: null,
      reservedBySessionKey: null,
      cooldownUntil: null,
      status: 'AVAILABLE',
    },
  });
}

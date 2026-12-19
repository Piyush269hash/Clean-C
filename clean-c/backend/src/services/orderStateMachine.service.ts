import type { Prisma } from '@prisma/client';
import {
  ALLOWED_ORDER_TRANSITIONS,
  CUSTOMER_TIMELINE_MILESTONES,
  type OrderStatus,
} from '../config/constants';
import { BadRequestError, NotFoundError } from '../lib/errors';
import { prisma } from '../lib/prisma';

export function isValidTransition(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) return false;
  const allowed = ALLOWED_ORDER_TRANSITIONS[from] ?? [];
  return allowed.includes(to);
}

export interface TransitionParams {
  orderId: string;
  toStatus: OrderStatus;
  changedByUserId?: string;
  changedByRole?: string;
  reason?: string;
  metadata?: unknown;
}

async function applyTransition(
  tx: Prisma.TransactionClient,
  params: TransitionParams,
) {
  const order = await tx.order.findUnique({ where: { id: params.orderId } });
  if (!order) {
    throw new NotFoundError('Order not found');
  }

  const fromStatus = order.status as OrderStatus;
  if (!isValidTransition(fromStatus, params.toStatus)) {
    throw new BadRequestError(
      `Invalid order status transition from ${fromStatus} to ${params.toStatus}`,
      'INVALID_STATUS_TRANSITION',
      { fromStatus, toStatus: params.toStatus },
    );
  }

  const updateData: Record<string, unknown> = {
    status: params.toStatus,
  };
  if (params.toStatus === 'COMPLETED') {
    updateData.completedAt = new Date();
  }
  if (params.toStatus === 'CANCELLED') {
    updateData.isCancelled = true;
    updateData.cancelledBy = params.changedByRole ?? 'SYSTEM';
    updateData.cancelReason = params.reason ?? null;
  }

  const updated = await tx.order.update({
    where: { id: order.id },
    data: updateData,
  });

  await tx.orderStatusHistory.create({
    data: {
      orderId: order.id,
      fromStatus,
      toStatus: params.toStatus,
      changedByUserId: params.changedByUserId ?? null,
      changedByRole: params.changedByRole ?? null,
      reason: params.reason ?? null,
      metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    },
  });

  return updated;
}

/**
 * Applies a status transition and its history row.
 *
 * Pass `tx` to join an existing transaction (callers that must update an order
 * and its related rows atomically). Omit it to open a single-use transaction.
 */
export async function transitionOrderStatus(
  params: TransitionParams,
  tx?: Prisma.TransactionClient,
) {
  if (tx) return applyTransition(tx, params);
  return prisma.$transaction((client) => applyTransition(client, params));
}

export function buildCustomerTimeline(
  currentStatus: string,
  history: Array<{ toStatus: string; createdAt: Date }>,
) {
  const reachedMap = new Map<string, Date>();
  for (const h of history) {
    if (!reachedMap.has(h.toStatus)) {
      reachedMap.set(h.toStatus, h.createdAt);
    }
  }

  return CUSTOMER_TIMELINE_MILESTONES.map((m) => ({
    key: m.key,
    label: m.label,
    completed: reachedMap.has(m.key) || currentStatus === m.key,
    timestamp: reachedMap.get(m.key) ?? null,
  }));
}

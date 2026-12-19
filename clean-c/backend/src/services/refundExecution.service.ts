import { prisma } from '../lib/prisma';
import type { Prisma } from '@prisma/client';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { recordAuditLog } from '../lib/audit';
import { logger } from '../lib/logger';
import { refundAdapter } from '../adapters/refund.adapter';
import {
  COMMITTED_REFUND_STATUSES,
  isValidRefundTransition,
  validateRefundAmount,
} from './refund.service';
import { transitionOrderStatus } from './orderStateMachine.service';
import { isValidTransition as isValidOrderTransition } from './orderStateMachine.service';
import type { OrderStatus } from '../config/constants';
import { ORDER_STATUSES } from '../config/constants';

export interface ExecuteRefundInput {
  refundId: string;
  actorUserId: string;
  ipAddress?: string | null;
}

export interface ExecuteRefundResult {
  refundId: string;
  status: 'PROCESSED' | 'FAILED';
  providerRefundId?: string;
  providerStatus?: 'processed' | 'pending';
  isMock?: boolean;
  error?: string;
}

/**
 * Executes an APPROVED refund through the provider that captured the payment.
 *
 * The APPROVED -> PROCESSING claim is a single conditional update, so two
 * concurrent execution requests cannot both call the provider. On failure the
 * refund moves to FAILED (retryable via FAILED -> APPROVED) and the error is
 * re-thrown so the caller gets a non-2xx response.
 */
export async function executeRefund(input: ExecuteRefundInput): Promise<ExecuteRefundResult> {
  const claim = await prisma.refund.updateMany({
    where: { id: input.refundId, status: 'APPROVED' },
    data: { status: 'PROCESSING' },
  });
  if (claim.count === 0) {
    throw new ConflictError(
      'Refund is not in an executable state. Only APPROVED refunds can be executed.',
      'REFUND_NOT_EXECUTABLE',
    );
  }

  const refund = await prisma.refund.findUnique({
    where: { id: input.refundId },
    include: { payment: true, order: true },
  });
  if (!refund) {
    // The claim above matched, so this should be unreachable.
    throw new NotFoundError('Refund not found');
  }

  const otherCommitted = await prisma.refund.aggregate({
    where: {
      paymentId: refund.paymentId,
      id: { not: refund.id },
      status: { in: [...COMMITTED_REFUND_STATUSES] },
    },
    _sum: { amountInr: true },
  });

  const amountCheck = validateRefundAmount({
    amountInr: refund.amountInr,
    paymentAmountInr: refund.payment.amountInr,
    alreadyCommittedInr: otherCommitted._sum.amountInr ?? 0,
  });

  if (!amountCheck.valid) {
    const message = amountCheck.reason ?? 'Refund amount is invalid.';
    await markFailed(refund.id, refund.notes, message);
    await recordAuditLog({
      actorUserId: input.actorUserId,
      actorRole: 'ADMIN',
      action: 'REFUND_EXECUTION_REJECTED',
      entityType: 'Refund',
      entityId: refund.id,
      reason: message,
      ipAddress: input.ipAddress ?? null,
    });
    throw new BadRequestError(message, 'REFUND_AMOUNT_INVALID');
  }

  const provider: 'RAZORPAY' | 'DEV_MOCK' =
    refund.payment.provider === 'DEV_MOCK' ? 'DEV_MOCK' : 'RAZORPAY';

  try {
    const result = await refundAdapter.executeRefund({
      provider,
      providerPaymentId: refund.payment.providerPaymentId,
      amountInr: refund.amountInr,
      refundId: refund.id,
      notes: { orderId: refund.orderId, category: refund.category },
    });

    await prisma.$transaction(async (tx) => {
      await tx.refund.update({
        where: { id: refund.id },
        data: {
          status: 'PROCESSED',
          providerRefundId: result.providerRefundId,
          approvedByAdminId: refund.approvedByAdminId ?? input.actorUserId,
          notes: appendNote(
            refund.notes,
            `Provider ${result.provider} refund ${result.providerStatus}${
              result.isMock ? ' (mock)' : ''
            }`,
          ),
        },
      });

      const committed = await tx.refund.aggregate({
        where: {
          paymentId: refund.paymentId,
          status: { in: ['PROCESSING', 'PROCESSED'] },
        },
        _sum: { amountInr: true },
      });
      const refundedTotal = committed._sum.amountInr ?? 0;
      const fullyRefunded = refundedTotal >= refund.payment.amountInr;

      await tx.payment.update({
        where: { id: refund.paymentId },
        data: fullyRefunded ? { status: 'REFUNDED' } : { status: refund.payment.status },
      });

      // Only a fully refunded payment moves the order to REFUNDED. A partial or
      // damage-compensation refund settles money without rewriting order state.
      if (fullyRefunded) {
        await reconcileOrderStatus(tx, {
          orderId: refund.orderId,
          currentStatus: refund.order.status,
          actorUserId: input.actorUserId,
          reason: `Refund ${refund.id} processed`,
        });
      }

      await recordAuditLog(
        {
          actorUserId: input.actorUserId,
          actorRole: 'ADMIN',
          action: 'REFUND_PROCESSED',
          entityType: 'Refund',
          entityId: refund.id,
          fieldChanged: 'status',
          previousValue: 'APPROVED',
          newValue: {
            status: 'PROCESSED',
            amountInr: refund.amountInr,
            providerRefundId: result.providerRefundId,
            providerStatus: result.providerStatus,
          },
          reason: 'Refund executed via provider adapter',
          ipAddress: input.ipAddress ?? null,
        },
        tx,
      );
    });

    return {
      refundId: refund.id,
      status: 'PROCESSED',
      providerRefundId: result.providerRefundId,
      providerStatus: result.providerStatus,
      isMock: result.isMock,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Refund provider call failed';
    const code = (error as { code?: string }).code;
    logger.warn('Refund execution failed', { refundId: refund.id, code, message });

    await markFailed(refund.id, refund.notes, message);
    await recordAuditLog({
      actorUserId: input.actorUserId,
      actorRole: 'ADMIN',
      action: 'REFUND_EXECUTION_FAILED',
      entityType: 'Refund',
      entityId: refund.id,
      reason: message,
      newValue: { code },
      ipAddress: input.ipAddress ?? null,
    }).catch((auditError) => {
      logger.error('Failed to audit refund failure', { refundId: refund.id, error: String(auditError) });
    });

    throw error;
  }
}

/**
 * Moves a refund between statuses under the refund state machine.
 * PROCESSED is intentionally excluded: it may only be reached by executing
 * through the provider adapter, never by an admin typing a status.
 */
export async function transitionRefundStatus(params: {
  refundId: string;
  toStatus: string;
  actorUserId: string;
  notes?: string;
  ipAddress?: string | null;
}) {
  if (params.toStatus === 'PROCESSED' || params.toStatus === 'PROCESSING') {
    throw new BadRequestError(
      'Use the refund execute endpoint to process a refund.',
      'REFUND_REQUIRES_EXECUTION',
    );
  }

  const refund = await prisma.refund.findUnique({ where: { id: params.refundId } });
  if (!refund) throw new NotFoundError('Refund not found');

  if (!isValidRefundTransition(refund.status, params.toStatus)) {
    throw new BadRequestError(
      `Invalid refund status transition from ${refund.status} to ${params.toStatus}`,
      'INVALID_REFUND_TRANSITION',
      { fromStatus: refund.status, toStatus: params.toStatus },
    );
  }

  const updated = await prisma.refund.update({
    where: { id: refund.id },
    data: {
      status: params.toStatus,
      approvedByAdminId:
        params.toStatus === 'APPROVED' ? params.actorUserId : refund.approvedByAdminId,
      notes: appendNote(refund.notes, params.notes),
    },
  });

  await recordAuditLog({
    actorUserId: params.actorUserId,
    actorRole: 'ADMIN',
    action: 'REFUND_STATUS_CHANGE',
    entityType: 'Refund',
    entityId: refund.id,
    fieldChanged: 'status',
    previousValue: refund.status,
    newValue: params.toStatus,
    reason: params.notes ?? null,
    ipAddress: params.ipAddress ?? null,
  });

  return updated;
}

async function markFailed(
  refundId: string,
  existingNotes: string | null | undefined,
  message: string,
): Promise<void> {
  await prisma.refund.updateMany({
    where: { id: refundId, status: 'PROCESSING' },
    data: {
      status: 'FAILED',
      notes: appendNote(existingNotes, message),
    },
  });
}

function appendNote(existing: string | null | undefined, addition?: string | null): string | null {
  if (!addition) return existing ?? null;
  return existing ? `${existing}\n${addition}` : addition;
}

async function reconcileOrderStatus(
  tx: Prisma.TransactionClient,
  params: { orderId: string; currentStatus: string; actorUserId: string; reason: string },
): Promise<void> {
  // A completed damage-compensation refund must not rewrite the order status;
  // only orders already on a refund path move to REFUNDED.
  if (!isValidOrderTransition(params.currentStatus as OrderStatus, ORDER_STATUSES.REFUNDED)) {
    return;
  }
  await transitionOrderStatus(
    {
      orderId: params.orderId,
      toStatus: ORDER_STATUSES.REFUNDED,
      changedByUserId: params.actorUserId,
      changedByRole: 'ADMIN',
      reason: params.reason,
    },
    tx,
  );
}

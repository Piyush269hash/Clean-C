import { ORDER_STATUSES, SERVICE_TYPES } from '../config/constants';

export const REFUND_STATUSES = [
  'REQUESTED',
  'PENDING',
  'APPROVED',
  'PROCESSING',
  'PROCESSED',
  'FAILED',
  'REJECTED',
] as const;

export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** Refund statuses that reserve part of the captured payment. */
export const COMMITTED_REFUND_STATUSES: readonly string[] = [
  'REQUESTED',
  'PENDING',
  'APPROVED',
  'PROCESSING',
  'PROCESSED',
];

/**
 * Allowed refund transitions. PROCESSED and REJECTED are terminal.
 * FAILED may return to APPROVED so an operator can retry after fixing the cause.
 * PROCESSING is the atomic claim held while the provider call is in flight.
 */
export const ALLOWED_REFUND_TRANSITIONS: Record<RefundStatus, RefundStatus[]> = {
  REQUESTED: ['PENDING', 'APPROVED', 'REJECTED'],
  PENDING: ['APPROVED', 'REJECTED'],
  APPROVED: ['PROCESSING', 'FAILED', 'REJECTED'],
  PROCESSING: ['PROCESSED', 'FAILED'],
  FAILED: ['APPROVED', 'REJECTED'],
  PROCESSED: [],
  REJECTED: [],
};

export function isValidRefundTransition(from: string, to: string): boolean {
  if (from === to) return false;
  const allowed = ALLOWED_REFUND_TRANSITIONS[from as RefundStatus];
  if (!allowed) return false;
  return allowed.includes(to as RefundStatus);
}

/**
 * Guards against refunding more than was captured, including earlier refunds.
 * Returns the amount still available so callers can clamp or reject.
 */
export function validateRefundAmount(input: {
  amountInr: number;
  paymentAmountInr: number;
  alreadyCommittedInr?: number;
}): { valid: boolean; remainingInr: number; reason?: string } {
  const already = Math.max(0, Math.round(input.alreadyCommittedInr ?? 0));
  const available = Math.max(0, Math.round(input.paymentAmountInr) - already);
  const requested = Math.round(input.amountInr);

  if (!Number.isFinite(requested) || requested <= 0) {
    return { valid: false, remainingInr: available, reason: 'Refund amount must be greater than zero.' };
  }
  if (requested > available) {
    return {
      valid: false,
      remainingInr: available,
      reason: `Refund amount exceeds the refundable balance (₹${available}).`,
    };
  }
  return { valid: true, remainingInr: available - requested };
}

export interface RefundCalculationInput {
  serviceType: string;
  status: string;
  serviceSubtotalInr: number;
  comboDiscountInr: number;
  bookingFeeInr: number;
  finalAmountInr: number;
  washComponentInr: number;
  ironComponentInr: number;
}

export function calculateCancellationRefund(order: {
  status: string;
  bookingFeeInr: number;
  finalAmountInr: number;
  cancelledByCleanC?: boolean;
}): { eligible: boolean; amountInr: number; reason: string } {
  if (order.cancelledByCleanC) {
    return {
      eligible: true,
      amountInr: order.finalAmountInr,
      reason: 'Full refund (cancelled by Clean C)',
    };
  }

  if (order.status === ORDER_STATUSES.CUSTOMER_UNAVAILABLE) {
    return {
      eligible: false,
      amountInr: 0,
      reason: 'No automatic refund for customer-unavailable cases; requires admin review.',
    };
  }

  const preDispatchStatuses: string[] = [
    ORDER_STATUSES.PAYMENT_PENDING,
    ORDER_STATUSES.CONFIRMED,
    ORDER_STATUSES.AWAITING_ASSIGNMENT,
    ORDER_STATUSES.ASSIGNED,
  ];

  if (preDispatchStatuses.includes(order.status)) {
    return {
      eligible: true,
      amountInr: order.finalAmountInr,
      reason: 'Free cancellation before dispatch (full refund).',
    };
  }

  if (order.status === ORDER_STATUSES.EN_ROUTE) {
    const refundable = Math.max(0, order.finalAmountInr - order.bookingFeeInr);
    return {
      eligible: refundable > 0,
      amountInr: refundable,
      reason: 'After dispatch: service charges refunded, booking fee retained.',
    };
  }

  return {
    eligible: false,
    amountInr: 0,
    reason: `Automatic refund not eligible in status ${order.status}; submit support request for admin review.`,
  };
}

/**
 * Damage compensation rules:
 * - Verified washing damage: 50% of relevant wash component
 * - Verified ironing damage: 50% of relevant iron component
 * - For combo orders, allocate the combo discount proportionally before calculating compensation.
 */
export function calculateDamageCompensation(input: {
  serviceType: string;
  damageType: 'WASH_DAMAGE' | 'IRON_DAMAGE';
  washComponentInr: number;
  ironComponentInr: number;
  comboDiscountInr: number;
}): number {
  const rawTotal = input.washComponentInr + input.ironComponentInr;
  if (rawTotal <= 0) return 0;

  let effectiveWash = input.washComponentInr;
  let effectiveIron = input.ironComponentInr;

  if (input.serviceType === SERVICE_TYPES.WASH_IRON_COMBO && input.comboDiscountInr > 0) {
    const washShare = input.washComponentInr / rawTotal;
    const ironShare = input.ironComponentInr / rawTotal;
    effectiveWash = Math.max(0, input.washComponentInr - input.comboDiscountInr * washShare);
    effectiveIron = Math.max(0, input.ironComponentInr - input.comboDiscountInr * ironShare);
  }

  if (input.damageType === 'WASH_DAMAGE') {
    return Math.round(effectiveWash * 0.5);
  }
  return Math.round(effectiveIron * 0.5);
}

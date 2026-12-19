import { describe, it, expect } from 'vitest';
import { isValidTransition } from '../src/services/orderStateMachine.service';
import {
  calculateCancellationRefund,
  calculateDamageCompensation,
  isValidRefundTransition,
  validateRefundAmount,
} from '../src/services/refund.service';

describe('Order State Machine & Refund Rules', () => {
  it('enforces valid and invalid order status transitions', () => {
    expect(isValidTransition('PAYMENT_PENDING', 'CONFIRMED')).toBe(true);
    expect(isValidTransition('ARRIVED', 'OTP_VERIFIED')).toBe(true);
    expect(isValidTransition('PAYMENT_PENDING', 'COMPLETED')).toBe(false);
    expect(isValidTransition('COMPLETED', 'IN_PROGRESS')).toBe(false);
    expect(isValidTransition('REFUNDED', 'CANCELLED')).toBe(false);
  });

  it('calculates cancellation refunds according to dispatch stage', () => {
    const beforeDispatch = calculateCancellationRefund({
      status: 'ASSIGNED',
      bookingFeeInr: 40,
      finalAmountInr: 140,
    });
    expect(beforeDispatch.eligible).toBe(true);
    expect(beforeDispatch.amountInr).toBe(140);

    const afterDispatch = calculateCancellationRefund({
      status: 'EN_ROUTE',
      bookingFeeInr: 40,
      finalAmountInr: 140,
    });
    expect(afterDispatch.eligible).toBe(true);
    expect(afterDispatch.amountInr).toBe(100);

    const unavailable = calculateCancellationRefund({
      status: 'CUSTOMER_UNAVAILABLE',
      bookingFeeInr: 40,
      finalAmountInr: 140,
    });
    expect(unavailable.eligible).toBe(false);
    expect(unavailable.amountInr).toBe(0);
  });

  it('allocates combo discount proportionally before calculating 50% damage compensation', () => {
    // Wash = 60, Iron = 40, Combo discount = 20 -> effective wash = 48 -> 50% = 24
    const comp = calculateDamageCompensation({
      serviceType: 'WASH_IRON_COMBO',
      damageType: 'WASH_DAMAGE',
      washComponentInr: 60,
      ironComponentInr: 40,
      comboDiscountInr: 20,
    });
    expect(comp).toBe(24);
  });

  it('enforces the refund state machine and refuses direct PROCESSED', () => {
    expect(isValidRefundTransition('APPROVED', 'PROCESSING')).toBe(true);
    expect(isValidRefundTransition('PROCESSING', 'PROCESSED')).toBe(true);
    expect(isValidRefundTransition('PROCESSING', 'FAILED')).toBe(true);
    expect(isValidRefundTransition('FAILED', 'APPROVED')).toBe(true);
    expect(isValidRefundTransition('PROCESSED', 'APPROVED')).toBe(false);
    expect(isValidRefundTransition('REJECTED', 'APPROVED')).toBe(false);
    expect(isValidRefundTransition('APPROVED', 'PROCESSED')).toBe(false);
  });

  it('rejects refunds that exceed the captured payment balance', () => {
    const overRefund = validateRefundAmount({
      amountInr: 120,
      paymentAmountInr: 100,
      alreadyCommittedInr: 0,
    });
    expect(overRefund.valid).toBe(false);
    expect(overRefund.remainingInr).toBe(100);

    const alreadyPartlyRefunded = validateRefundAmount({
      amountInr: 60,
      paymentAmountInr: 100,
      alreadyCommittedInr: 50,
    });
    expect(alreadyPartlyRefunded.valid).toBe(false);
    expect(alreadyPartlyRefunded.remainingInr).toBe(50);

    const ok = validateRefundAmount({
      amountInr: 50,
      paymentAmountInr: 100,
      alreadyCommittedInr: 50,
    });
    expect(ok.valid).toBe(true);
    expect(ok.remainingInr).toBe(0);

    const zero = validateRefundAmount({ amountInr: 0, paymentAmountInr: 100 });
    expect(zero.valid).toBe(false);
  });
});

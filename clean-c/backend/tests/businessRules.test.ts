import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRICING_CONFIG,
  POLICY_WINDOW_RECONCILIATION,
  UNRESOLVED_OWNER_DECISIONS,
} from '../src/config/constants';
import { computePurePriceBreakdown } from '../src/services/pricing.service';
import { SERVICE_TYPES, WASHING_METHODS } from '../src/config/constants';

const shirt = {
  garmentCategoryId: 'shirt-id',
  name: 'Shirt',
  quantity: 2,
  ironPriceInr: 11,
  washPriceInr: 12,
  handWashPriceInr: null,
  isExcluded: false,
};

describe('Business rule decisions', () => {
  it('keeps the owner-approved ETA > 30 minute fee at ₹150', () => {
    expect(DEFAULT_PRICING_CONFIG.etaAbove30FeeInr).toBe(150);

    const result = computePurePriceBreakdown(
      {
        serviceType: SERVICE_TYPES.INSTANT_IRON,
        washingMethod: WASHING_METHODS.NONE,
        etaMinutes: 35,
        items: [shirt],
      },
      DEFAULT_PRICING_CONFIG,
    );

    expect(result.bookingFeeInr).toBe(150);
    expect(result.finalAmountInr).toBe(172);
  });

  it('does not present unresolved rules as invented values', () => {
    expect(DEFAULT_PRICING_CONFIG.distanceSurchargePerKm).toBeNull();
    expect(DEFAULT_PRICING_CONFIG.lostClothesCompensationPolicy).toBe('ADMIN_REVIEW');
    expect(DEFAULT_PRICING_CONFIG.handWashEnabled).toBe(false);
    expect(DEFAULT_PRICING_CONFIG.extraGarmentComboDiscount).toBe(false);
  });

  it('keeps both documented policy windows without reconciling them', () => {
    expect(DEFAULT_PRICING_CONFIG.complaintWindowHours).toBe(6);
    expect(DEFAULT_PRICING_CONFIG.refundWindowHours).toBe(24);
    expect(POLICY_WINDOW_RECONCILIATION).toBe('PENDING_OWNER_APPROVAL');
  });

  it('lists every unresolved owner decision with a documentation reference', () => {
    const ids = UNRESOLVED_OWNER_DECISIONS.map((decision) => decision.id);

    expect(ids).toContain('hand_wash_prices');
    expect(ids).toContain('service_area_boundaries');
    expect(ids).toContain('lost_clothes_compensation');
    expect(ids).toContain('employee_emergency_workflow');
    expect(ids).not.toContain('eta_above_30_fee');

    for (const decision of UNRESOLVED_OWNER_DECISIONS) {
      expect(decision.reference).toBe('DEPLOYMENT.md#4');
    }
  });
});

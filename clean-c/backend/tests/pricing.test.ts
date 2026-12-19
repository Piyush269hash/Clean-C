import { describe, it, expect } from 'vitest';
import { computePurePriceBreakdown } from '../src/services/pricing.service';
import { DEFAULT_PRICING_CONFIG, SERVICE_TYPES, WASHING_METHODS } from '../src/config/constants';

describe('Pricing Engine (Clean C Business Rules)', () => {
  const shirt = {
    garmentCategoryId: 'shirt-id',
    name: 'Shirt',
    quantity: 2,
    ironPriceInr: 11,
    washPriceInr: 12,
    handWashPriceInr: null,
    isExcluded: false,
  };

  const jeans = {
    garmentCategoryId: 'jeans-id',
    name: 'Jeans',
    quantity: 1,
    ironPriceInr: 15,
    washPriceInr: 16,
    handWashPriceInr: null,
    isExcluded: false,
  };

  it('calculates Only Iron subtotal and booking fee for 0-10 min ETA', () => {
    const result = computePurePriceBreakdown(
      {
        serviceType: SERVICE_TYPES.ONLY_IRON,
        washingMethod: WASHING_METHODS.NONE,
        etaMinutes: 8,
        items: [shirt],
      },
      DEFAULT_PRICING_CONFIG,
    );

    expect(result.ironSubtotalInr).toBe(22);
    expect(result.serviceSubtotalInr).toBe(22);
    expect(result.bookingFeeInr).toBe(40);
    expect(result.finalAmountInr).toBe(62);
  });

  it('calculates Wash + Iron Combo with 20% discount rounded UP to next whole rupee', () => {
    // 2 Shirts: wash = 24, iron = 22 -> raw = 46; 46 * 0.80 = 36.8 -> ceil = 37
    const result = computePurePriceBreakdown(
      {
        serviceType: SERVICE_TYPES.WASH_IRON_COMBO,
        washingMethod: WASHING_METHODS.MACHINE,
        etaMinutes: 15,
        items: [shirt],
      },
      DEFAULT_PRICING_CONFIG,
    );

    expect(result.washSubtotalInr).toBe(24);
    expect(result.ironSubtotalInr).toBe(22);
    expect(result.serviceSubtotalInr).toBe(37);
    expect(result.comboDiscountInr).toBe(9);
    expect(result.bookingFeeInr).toBe(80); // >10-20 min tier
    expect(result.finalAmountInr).toBe(117);
  });

  it('applies ₹120 booking fee for >20-30 min ETA and waives fee when >20 clothes', () => {
    const withFee = computePurePriceBreakdown(
      {
        serviceType: SERVICE_TYPES.ONLY_WASH,
        washingMethod: WASHING_METHODS.MACHINE,
        etaMinutes: 25,
        items: [{ ...jeans, quantity: 20 }],
      },
      DEFAULT_PRICING_CONFIG,
    );
    expect(withFee.bookingFeeInr).toBe(120);
    expect(withFee.bookingFeeWaived).toBe(false);

    const waived = computePurePriceBreakdown(
      {
        serviceType: SERVICE_TYPES.ONLY_WASH,
        washingMethod: WASHING_METHODS.MACHINE,
        etaMinutes: 25,
        items: [{ ...jeans, quantity: 21 }],
      },
      DEFAULT_PRICING_CONFIG,
    );
    expect(waived.bookingFeeInr).toBe(0);
    expect(waived.bookingFeeWaived).toBe(true);
  });

  it('applies ₹150 booking fee for ETA > 30 min', () => {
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
    expect(result.finalAmountInr).toBe(22 + 150);
  });

  it('rejects excluded garments (Shoes, Blankets, Carpets, Undergarments)', () => {
    expect(() =>
      computePurePriceBreakdown(
        {
          serviceType: SERVICE_TYPES.ONLY_WASH,
          washingMethod: WASHING_METHODS.MACHINE,
          items: [{ ...shirt, name: 'Shoes', isExcluded: true }],
        },
        DEFAULT_PRICING_CONFIG,
      ),
    ).toThrow(/excluded/i);
  });

  it('blocks Hand Wash until admin enables and configures hand-wash prices', () => {
    expect(() =>
      computePurePriceBreakdown(
        {
          serviceType: SERVICE_TYPES.ONLY_WASH,
          washingMethod: WASHING_METHODS.HAND,
          items: [shirt],
        },
        DEFAULT_PRICING_CONFIG,
      ),
    ).toThrow(/disabled/i);

    const enabledConfig = { ...DEFAULT_PRICING_CONFIG, handWashEnabled: true };
    const result = computePurePriceBreakdown(
      {
        serviceType: SERVICE_TYPES.ONLY_WASH,
        washingMethod: WASHING_METHODS.HAND,
        items: [{ ...shirt, handWashPriceInr: 22 }],
      },
      enabledConfig,
    );
    expect(result.serviceSubtotalInr).toBe(44);
    expect(result.handWashSurchargeInr).toBe(20);
  });
});

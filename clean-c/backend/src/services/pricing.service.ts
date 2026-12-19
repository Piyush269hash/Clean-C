import { prisma } from '../lib/prisma';
import {
  DEFAULT_PRICING_CONFIG,
  SERVICE_TYPES,
  WASHING_METHODS,
  type PricingConfig,
  type ServiceType,
  type WashingMethod,
} from '../config/constants';
import { BadRequestError } from '../lib/errors';

export interface GarmentInputItem {
  garmentCategoryId: string;
  quantity: number;
}

export interface PriceCalculationInput {
  serviceType: ServiceType;
  washingMethod: WashingMethod;
  items: GarmentInputItem[];
  etaMinutes?: number | null;
}

export interface CalculatedOrderItem {
  garmentCategoryId: string;
  garmentNameSnapshot: string;
  quantity: number;
  unitWashPriceInr: number;
  unitIronPriceInr: number;
  unitHandWashPriceInr: number;
  lineTotalInr: number;
}

export interface PriceBreakdown {
  items: CalculatedOrderItem[];
  totalGarmentCount: number;
  washSubtotalInr: number;
  ironSubtotalInr: number;
  serviceSubtotalInr: number;
  comboDiscountInr: number;
  handWashSurchargeInr: number;
  bookingFeeInr: number;
  bookingFeeWaived: boolean;
  finalAmountInr: number;
  notices: string[];
}

export async function getPricingConfig() {
  const rows = await prisma.pricingConfiguration.findMany();
  const config: Record<string, unknown> = { ...DEFAULT_PRICING_CONFIG };
  for (const row of rows) {
    try {
      config[row.key] = JSON.parse(row.valueJson);
    } catch {
      config[row.key] = row.valueJson;
    }
  }
  return config as unknown as PricingConfig;
}

export function computePurePriceBreakdown(
  params: {
    serviceType: ServiceType;
    washingMethod: WashingMethod;
    etaMinutes?: number | null;
    items: Array<{
      garmentCategoryId: string;
      name: string;
      quantity: number;
      ironPriceInr: number;
      washPriceInr: number;
      handWashPriceInr: number | null;
      isExcluded: boolean;
    }>;
  },
  config: PricingConfig,
): PriceBreakdown {
  if (!params.items.length) {
    throw new BadRequestError('At least one garment is required', 'EMPTY_GARMENTS');
  }

  const requiresWash =
    params.serviceType === SERVICE_TYPES.ONLY_WASH ||
    params.serviceType === SERVICE_TYPES.WASH_IRON_COMBO;

  if (requiresWash && params.washingMethod === WASHING_METHODS.NONE) {
    throw new BadRequestError(
      'Washing method (MACHINE or HAND) is required for wash services',
      'WASHING_METHOD_REQUIRED',
    );
  }

  if (requiresWash && params.washingMethod === WASHING_METHODS.HAND && !config.handWashEnabled) {
    throw new BadRequestError(
      'Hand wash is currently disabled until admin configures hand-wash pricing.',
      'HAND_WASH_NOT_CONFIGURED',
    );
  }

  const notices: string[] = [];
  let totalGarmentCount = 0;
  let washSubtotalInr = 0;
  let ironSubtotalInr = 0;
  let handWashSurchargeInr = 0;
  const calculatedItems: CalculatedOrderItem[] = [];

  for (const item of params.items) {
    if (item.quantity <= 0 || !Number.isInteger(item.quantity)) {
      throw new BadRequestError(`Invalid quantity for ${item.name}`, 'INVALID_QUANTITY');
    }
    if (item.isExcluded) {
      throw new BadRequestError(
        `${item.name} is excluded from Clean C booking (Shoes, Blankets, Carpets, Undergarments are not accepted).`,
        'EXCLUDED_GARMENT',
      );
    }

    totalGarmentCount += item.quantity;

    let unitWash = 0;
    let unitHandWash = 0;
    let unitIron = 0;

    if (requiresWash) {
      if (params.washingMethod === WASHING_METHODS.HAND) {
        if (item.handWashPriceInr === null || item.handWashPriceInr <= 0) {
          throw new BadRequestError(
            `Hand-wash price is not configured for ${item.name}.`,
            'HAND_WASH_PRICE_MISSING',
          );
        }
        unitWash = item.washPriceInr;
        unitHandWash = item.handWashPriceInr - item.washPriceInr;
        washSubtotalInr += item.handWashPriceInr * item.quantity;
        handWashSurchargeInr += Math.max(0, unitHandWash) * item.quantity;
      } else {
        unitWash = item.washPriceInr;
        washSubtotalInr += item.washPriceInr * item.quantity;
      }
    }

    if (
      params.serviceType === SERVICE_TYPES.ONLY_IRON ||
      params.serviceType === SERVICE_TYPES.INSTANT_IRON ||
      params.serviceType === SERVICE_TYPES.WASH_IRON_COMBO
    ) {
      unitIron = item.ironPriceInr;
      ironSubtotalInr += item.ironPriceInr * item.quantity;
    }

    const lineTotalInr =
      (params.washingMethod === WASHING_METHODS.HAND && requiresWash
        ? item.handWashPriceInr!
        : unitWash) *
        item.quantity +
      unitIron * item.quantity;

    calculatedItems.push({
      garmentCategoryId: item.garmentCategoryId,
      garmentNameSnapshot: item.name,
      quantity: item.quantity,
      unitWashPriceInr: unitWash,
      unitIronPriceInr: unitIron,
      unitHandWashPriceInr: Math.max(0, unitHandWash),
      lineTotalInr,
    });
  }

  const rawServiceSubtotal = washSubtotalInr + ironSubtotalInr;
  let comboDiscountInr = 0;
  let serviceSubtotalInr = rawServiceSubtotal;

  if (params.serviceType === SERVICE_TYPES.WASH_IRON_COMBO) {
    // Combo price: (Wash subtotal + Iron subtotal) * 0.80, rounded UP to next whole rupee
    const discountedTotal = Math.ceil(rawServiceSubtotal * config.comboMultiplier);
    comboDiscountInr = rawServiceSubtotal - discountedTotal;
    serviceSubtotalInr = discountedTotal;
  }

  // Booking fee calculation
  let bookingFeeInr = 0;
  let bookingFeeWaived = false;

  if (totalGarmentCount > config.bookingFeeWaiveThreshold) {
    bookingFeeWaived = true;
    bookingFeeInr = 0;
    notices.push(`Booking fee waived for orders with more than ${config.bookingFeeWaiveThreshold} clothes.`);
  } else if (params.etaMinutes !== null && params.etaMinutes !== undefined) {
    const eta = params.etaMinutes;
    if (eta <= 10) {
      bookingFeeInr = config.bookingFeeTiers[0]?.feeInr ?? 40;
    } else if (eta <= 20) {
      bookingFeeInr = config.bookingFeeTiers[1]?.feeInr ?? 80;
    } else if (eta <= 30) {
      bookingFeeInr = config.bookingFeeTiers[2]?.feeInr ?? 120;
    } else {
      if (config.etaAbove30FeeInr !== null && config.etaAbove30FeeInr !== undefined) {
        bookingFeeInr = config.etaAbove30FeeInr;
      } else {
        bookingFeeInr = 0;
        notices.push('ETA exceeds 30 minutes; booking fee for >30 min ETA is pending admin configuration (₹0 applied).');
      }
    }
  }

  const finalAmountInr = serviceSubtotalInr + bookingFeeInr;

  return {
    items: calculatedItems,
    totalGarmentCount,
    washSubtotalInr,
    ironSubtotalInr,
    serviceSubtotalInr,
    comboDiscountInr,
    handWashSurchargeInr,
    bookingFeeInr,
    bookingFeeWaived,
    finalAmountInr,
    notices,
  };
}

export async function calculateOrderPrice(input: PriceCalculationInput): Promise<PriceBreakdown> {
  const ids = input.items.map((i) => i.garmentCategoryId);
  const categories = await prisma.garmentCategory.findMany({
    where: { id: { in: ids }, isActive: true },
  });

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const mappedItems = input.items.map((item) => {
    const cat = categoryMap.get(item.garmentCategoryId);
    if (!cat) {
      throw new BadRequestError(`Garment category ${item.garmentCategoryId} not found`, 'GARMENT_NOT_FOUND');
    }
    return {
      garmentCategoryId: cat.id,
      name: cat.name,
      quantity: item.quantity,
      ironPriceInr: cat.ironPriceInr,
      washPriceInr: cat.washPriceInr,
      handWashPriceInr: cat.handWashPriceInr,
      isExcluded: cat.isExcluded,
    };
  });

  const config = await getPricingConfig();
  return computePurePriceBreakdown(
    {
      serviceType: input.serviceType,
      washingMethod: input.washingMethod,
      etaMinutes: input.etaMinutes,
      items: mappedItems,
    },
    config,
  );
}

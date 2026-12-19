import { prisma } from '../lib/prisma';
import { mapsAdapter } from '../adapters/maps.adapter';
import { getPricingConfig } from './pricing.service';
import { ConflictError, NotFoundError } from '../lib/errors';

export async function releaseExpiredReservations() {
  const now = new Date();
  await prisma.driverWasherPair.updateMany({
    where: {
      reservedUntil: { lt: now },
    },
    data: {
      reservedUntil: null,
      reservedBySessionKey: null,
    },
  });
}

export async function checkInstantIronAvailability(params: {
  addressId: string;
  customerId: string;
}) {
  await releaseExpiredReservations();

  const address = await prisma.address.findFirst({
    where: { id: params.addressId, customerId: params.customerId, deletedAt: null },
    include: { serviceArea: true },
  });

  if (!address) {
    throw new NotFoundError('Customer address not found');
  }

  const today = new Date().toISOString().slice(0, 10);
  const now = new Date();

  const pairs = await prisma.driverWasherPair.findMany({
    where: {
      serviceDate: today,
      isActive: true,
      status: 'AVAILABLE',
      OR: [{ reservedUntil: null }, { reservedUntil: { lt: now } }],
    },
    include: {
      driver: { include: { user: { select: { name: true, phone: true } } } },
      washer: { include: { user: { select: { name: true, phone: true } } } },
    },
  });

  const eligiblePairs = pairs.filter((p) => {
    if (p.currentLoad >= p.maxDailyCapacity) return false;
    if (p.cooldownUntil && p.cooldownUntil > now) return false;
    if (p.driver.status !== 'AVAILABLE' || p.washer.status !== 'AVAILABLE') return false;
    return true;
  });

  if (eligiblePairs.length === 0) {
    return {
      available: false,
      message: 'Sorry, this order cannot be pursued right now, as there is no pair available right now.',
      offerSchedule: true,
      bestPair: null,
    };
  }

  const dest =
    address.lat !== null && address.lng !== null ? { lat: address.lat, lng: address.lng } : null;

  const evaluated = await Promise.all(
    eligiblePairs.map(async (pair) => {
      const origin =
        pair.currentLat !== null && pair.currentLng !== null
          ? { lat: pair.currentLat, lng: pair.currentLng }
          : pair.driver.currentLat !== null && pair.driver.currentLng !== null
            ? { lat: pair.driver.currentLat, lng: pair.driver.currentLng }
            : { lat: 26.818, lng: 75.86 }; // Default Jaipur hub fallback when GPS not yet reported

      const eta = await mapsAdapter.estimateRouteEta(origin, dest ?? { lat: 26.8124, lng: 75.8648 });
      return {
        pair,
        etaMinutes: eta.etaMinutes ?? 25,
        distanceKm: eta.distanceKm,
        etaSource: eta.source,
      };
    }),
  );

  evaluated.sort((a, b) => a.etaMinutes - b.etaMinutes);
  const best = evaluated[0];
  const exceeds30Minutes = best.etaMinutes > 30;

  return {
    available: true,
    exceeds30Minutes,
    promiseMessage: exceeds30Minutes
      ? `Estimated arrival is ${best.etaMinutes} minutes (exceeds our 30-minute target). Would you like to continue?`
      : 'In 30 minutes, a washer aunty will be at your doorstep.',
    bestPair: {
      pairId: best.pair.id,
      pairName: best.pair.name,
      etaMinutes: best.etaMinutes,
      distanceKm: best.distanceKm,
      etaSource: best.etaSource,
    },
  };
}

/**
 * Atomically reserves a pair for 7 minutes from payment initiation.
 * Prevents two concurrent customers from reserving the same pair.
 */
export async function reservePairForInstantIron(params: {
  pairId: string;
  sessionKey: string;
}) {
  const config = await getPricingConfig();
  const reservationMinutes = config.instantIronReservationMinutes ?? 7;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + reservationMinutes * 60 * 1000);

  return prisma.$transaction(async (tx) => {
    // Atomic conditional update: only succeeds if pair is still unreserved (or expired) and available
    const updated = await tx.driverWasherPair.updateMany({
      where: {
        id: params.pairId,
        isActive: true,
        status: 'AVAILABLE',
        OR: [{ reservedUntil: null }, { reservedUntil: { lt: now } }],
      },
      data: {
        reservedUntil: expiresAt,
        reservedBySessionKey: params.sessionKey,
      },
    });

    if (updated.count === 0) {
      throw new ConflictError(
        'Selected pair was just reserved by another customer or is no longer available. Please re-check availability.',
        'PAIR_RESERVATION_CONFLICT',
      );
    }

    return { pairId: params.pairId, reservedUntil: expiresAt, sessionKey: params.sessionKey };
  });
}

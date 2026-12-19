import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';

const app = createApp();

const ENABLED_KEY = 'handWashEnabled';

describe('Admin pricing honesty and hand-wash guards', () => {
  const adminAgent = request.agent(app);
  let originalHandWashEnabled = 'false';
  let originalHandWashPrices: Array<{ id: string; handWashPriceInr: number | null }> = [];

  beforeAll(async () => {
    await adminAgent
      .post('/api/v1/auth/staff/login')
      .send({ identifier: 'admin@cleanc.in', password: 'Admin@CleanC2026' })
      .expect(200);

    const rows = await prisma.garmentCategory.findMany({
      select: { id: true, handWashPriceInr: true },
    });
    originalHandWashPrices = rows;

    const configRow = await prisma.pricingConfiguration.findUnique({ where: { key: ENABLED_KEY } });
    originalHandWashEnabled = configRow?.valueJson ?? 'false';

    // Deterministic starting point: hand wash off and no per-garment rates.
    await prisma.pricingConfiguration.upsert({
      where: { key: ENABLED_KEY },
      update: { valueJson: 'false' },
      create: { key: ENABLED_KEY, valueJson: 'false' },
    });
    await prisma.garmentCategory.updateMany({
      where: { isActive: true, isExcluded: false },
      data: { handWashPriceInr: null },
    });
  });

  afterAll(async () => {
    await prisma.pricingConfiguration.update({
      where: { key: ENABLED_KEY },
      data: { valueJson: originalHandWashEnabled },
    });
    for (const garment of originalHandWashPrices) {
      await prisma.garmentCategory.update({
        where: { id: garment.id },
        data: { handWashPriceInr: garment.handWashPriceInr },
      });
    }
  });

  it('returns the resolved policy the backend actually applies', async () => {
    const res = await adminAgent.get('/api/v1/admin/pricing').expect(200);

    expect(res.body.resolvedConfig.etaAbove30FeeInr).toBe(150);
    expect(res.body.resolvedConfig.distanceSurchargePerKm).toBeNull();
    expect(res.body.policyWindowReconciliation).toBe('PENDING_OWNER_APPROVAL');
    expect(Array.isArray(res.body.unresolvedDecisions)).toBe(true);
    expect(res.body.unresolvedDecisions.length).toBeGreaterThan(0);
  });

  it('refuses to enable hand wash while active garments have no hand-wash price', async () => {
    const res = await adminAgent
      .put('/api/v1/admin/pricing/config/handWashEnabled')
      .send({ value: true, reason: 'Attempt without prices' })
      .expect(400);

    expect(res.body.error.code).toBe('HAND_WASH_PRICES_MISSING');
  });

  it('enables hand wash once every active garment has a price, then refuses to unset one', async () => {
    await prisma.garmentCategory.updateMany({
      where: { isActive: true, isExcluded: false },
      data: { handWashPriceInr: 25 },
    });

    await adminAgent
      .put('/api/v1/admin/pricing/config/handWashEnabled')
      .send({ value: true, reason: 'All prices configured' })
      .expect(200);

    const garment = await prisma.garmentCategory.findFirst({
      where: { isActive: true, isExcluded: false },
      select: { id: true },
    });
    if (!garment) throw new Error('Seeded garments missing');

    const blocked = await adminAgent
      .patch(`/api/v1/admin/pricing/garments/${garment.id}`)
      .send({ handWashPriceInr: null, reason: 'Try to remove a live price' })
      .expect(400);
    expect(blocked.body.error.code).toBe('HAND_WASH_ENABLED_REQUIRES_PRICES');

    await adminAgent
      .put('/api/v1/admin/pricing/config/handWashEnabled')
      .send({ value: false, reason: 'Disable after test' })
      .expect(200);
  });

  it('rejects negative prices and unknown configuration keys', async () => {
    const garment = await prisma.garmentCategory.findFirst({
      where: { isActive: true, isExcluded: false },
      select: { id: true, ironPriceInr: true },
    });
    if (!garment) throw new Error('Seeded garments missing');

    const invalid = await adminAgent
      .patch(`/api/v1/admin/pricing/garments/${garment.id}`)
      .send({ ironPriceInr: -5 })
      .expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    // The failed update must not have changed the stored price.
    const unchanged = await prisma.garmentCategory.findUnique({ where: { id: garment.id } });
    expect(unchanged?.ironPriceInr).toBe(garment.ironPriceInr);

    const unknown = await adminAgent
      .put('/api/v1/admin/pricing/config/notARealKey')
      .send({ value: true })
      .expect(400);
    expect(unknown.body.error.code).toBe('UNKNOWN_PRICING_KEY');
  });
});

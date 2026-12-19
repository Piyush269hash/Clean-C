import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { signAuthToken } from '../src/middleware/auth';
import { resetCustomerTestData, resetTestPairs } from './helpers/resetTestData';

const app = createApp();

describe('Clean C Backend Integration & Security Tests', () => {
  let customerAgent: ReturnType<typeof request.agent>;
  let adminAgent: ReturnType<typeof request.agent>;
  let driverAgent: ReturnType<typeof request.agent>;
  let washerAgent: ReturnType<typeof request.agent>;
  let addressId = '';
  let shirtId = '';
  let slotId = '';
  let pairId = '';

  beforeAll(async () => {
    // The suite shares the local dev database. Clear this customer's previous
    // runs and reset pair load so repeated runs start from a known state.
    await resetCustomerTestData('+919876543210');
    await resetTestPairs();

    // Each role keeps its own HttpOnly cookie jar; no bearer tokens are issued.
    customerAgent = request.agent(app);
    adminAgent = request.agent(app);
    driverAgent = request.agent(app);
    washerAgent = request.agent(app);

    // Login Customer via Dev OTP
    await customerAgent
      .post('/api/v1/auth/customer/request-otp')
      .send({ phone: '+919876543210' })
      .expect(200);

    const custVerify = await customerAgent
      .post('/api/v1/auth/customer/verify-otp')
      .send({ phone: '+919876543210', code: '123456' })
      .expect(200);

    const cookieHeader = custVerify.headers['set-cookie'];
    const setCookie = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : String(cookieHeader);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(custVerify.body.token).toBeUndefined();

    // Login Admin
    await adminAgent
      .post('/api/v1/auth/staff/login')
      .send({ identifier: 'admin@cleanc.in', password: 'Admin@CleanC2026' })
      .expect(200);

    // Login Driver
    await driverAgent
      .post('/api/v1/auth/staff/login')
      .send({ identifier: '+919000000101', password: 'Staff@CleanC2026' })
      .expect(200);

    // Login Washer
    await washerAgent
      .post('/api/v1/auth/staff/login')
      .send({ identifier: '+919000000201', password: 'Staff@CleanC2026' })
      .expect(200);

    const addrRes = await customerAgent.get('/api/v1/customer/addresses').expect(200);
    addressId = addrRes.body.addresses[0].id;

    const garmentsRes = await request(app).get('/api/v1/customer/catalog/garments').expect(200);
    shirtId = garmentsRes.body.garments.find((g: { slug: string }) => g.slug === 'shirt').id;

    const slotsRes = await request(app).get('/api/v1/customer/catalog/slots').expect(200);
    slotId = slotsRes.body.slots.find((s: { isBreak: boolean }) => !s.isBreak).id;

    const pairsRes = await adminAgent.get('/api/v1/admin/pairs').expect(200);
    pairId = pairsRes.body.pairs[0].id;
  });

  it('authenticates with the HttpOnly cookie and rejects a bearer-only header', async () => {
    const me = await customerAgent.get('/api/v1/auth/me').expect(200);
    expect(me.body.user.role).toBe('CUSTOMER');

    const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } });
    if (!admin) throw new Error('Seeded admin missing');
    const bearerToken = signAuthToken({ userId: admin.id, role: 'ADMIN' });

    // A validly signed token must still fail when it is not presented as the
    // session cookie: cookie-only means exactly that.
    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${bearerToken}`)
      .expect(401);
  });

  it('clears the session cookie on logout', async () => {
    const throwawayAgent = request.agent(app);
    await throwawayAgent
      .post('/api/v1/auth/customer/request-otp')
      .send({ phone: '+919876543210' })
      .expect(200);
    await throwawayAgent
      .post('/api/v1/auth/customer/verify-otp')
      .send({ phone: '+919876543210', code: '123456' })
      .expect(200);

    await throwawayAgent.get('/api/v1/auth/me').expect(200);

    const logout = await throwawayAgent.post('/api/v1/auth/logout').expect(200);
    const cookieHeader = logout.headers['set-cookie'];
    const setCookie = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : String(cookieHeader);
    expect(setCookie).toContain('clean_c_token=;');

    await throwawayAgent.get('/api/v1/auth/me').expect(401);
  });

  it('serves a deny-by-default Content-Security-Policy', async () => {
    const res = await request(app).get('/api/v1/health').expect(200);
    const csp = String(res.headers['content-security-policy']);

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it('enforces RBAC: customer cannot access admin endpoints', async () => {
    await customerAgent.get('/api/v1/admin/dashboard').expect(403);
  });

  it('blocks unsupported Jaipur pincodes when adding an address', async () => {
    const res = await customerAgent
      .post('/api/v1/customer/addresses')
      .send({
        label: 'Outside Area',
        line1: '123 Test Street',
        areaName: 'Delhi',
        pincode: '110001',
      })
      .expect(400);
    expect(res.body.error.code).toBe('UNSUPPORTED_SERVICE_AREA');
  });

  it('prevents duplicate orders with idempotencyKey and completes full lifecycle', async () => {
    const idempotencyKey = `test-order-${Date.now()}`;
    const today = new Date().toISOString().slice(0, 10);

    const create1 = await customerAgent
      .post('/api/v1/customer/orders')
      .send({
        serviceType: 'ONLY_IRON',
        washingMethod: 'NONE',
        addressId,
        scheduledSlotId: slotId,
        scheduledDate: today,
        items: [{ garmentCategoryId: shirtId, quantity: 3 }],
        idempotencyKey,
      })
      .expect(201);

    const orderId = create1.body.order.id;
    expect(create1.body.order.finalAmountInr).toBe(33);

    const create2 = await customerAgent
      .post('/api/v1/customer/orders')
      .send({
        serviceType: 'ONLY_IRON',
        washingMethod: 'NONE',
        addressId,
        scheduledSlotId: slotId,
        scheduledDate: today,
        items: [{ garmentCategoryId: shirtId, quantity: 3 }],
        idempotencyKey,
      })
      .expect(200);
    expect(create2.body.duplicateIgnored).toBe(true);

    // Initiate & Verify Mock Payment
    const payInit = await customerAgent
      .post('/api/v1/payments/initiate')
      .send({ orderId })
      .expect(200);

    await customerAgent
      .post('/api/v1/payments/verify')
      .send({
        paymentId: payInit.body.paymentId,
        providerOrderId: payInit.body.providerOrderId,
        providerPaymentId: `mock_pay_${Date.now()}`,
      })
      .expect(200);

    // Admin assigns pair
    await adminAgent
      .post(`/api/v1/admin/orders/${orderId}/assign`)
      .send({ pairId, reason: 'Integration test assignment' })
      .expect(200);

    // Driver updates EN_ROUTE -> ARRIVED
    await driverAgent
      .post(`/api/v1/driver/orders/${orderId}/status`)
      .send({ status: 'EN_ROUTE' })
      .expect(200);

    await driverAgent
      .post(`/api/v1/driver/orders/${orderId}/status`)
      .send({ status: 'ARRIVED' })
      .expect(200);

    // Washer cannot start without OTP
    await washerAgent.post(`/api/v1/washer/orders/${orderId}/start`).expect(400);

    // Washer verifies OTP
    await washerAgent
      .post(`/api/v1/washer/orders/${orderId}/verify-otp`)
      .send({ code: '123456' })
      .expect(200);

    // Washer starts service
    await washerAgent.post(`/api/v1/washer/orders/${orderId}/start`).expect(200);

    // Washer cannot complete without verifying garments
    await washerAgent.post(`/api/v1/washer/orders/${orderId}/complete`).expect(400);

    const orderDetails = await washerAgent.get(`/api/v1/washer/orders/${orderId}`).expect(200);
    const itemId = orderDetails.body.order.items[0].id;

    await washerAgent
      .post(`/api/v1/washer/orders/${orderId}/verify-garments`)
      .send({ items: [{ orderItemId: itemId, verifiedQuantity: 3 }] })
      .expect(200);

    // Washer completes service
    const completed = await washerAgent.post(`/api/v1/washer/orders/${orderId}/complete`).expect(200);
    expect(completed.body.order.status).toBe('COMPLETED');
  });

  it('handles concurrent Instant Iron reservations safely (only 1 succeeds)', async () => {
    // Reset pair reservation for test
    await prisma.driverWasherPair.update({
      where: { id: pairId },
      data: { reservedUntil: null, reservedBySessionKey: null, cooldownUntil: null, status: 'AVAILABLE' },
    });

    const [res1, res2] = await Promise.all([
      customerAgent
        .post('/api/v1/instant-iron/reserve')
        .send({ pairId, sessionKey: 'session-A-12345' }),
      customerAgent
        .post('/api/v1/instant-iron/reserve')
        .send({ pairId, sessionKey: 'session-B-67890' }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it('captures payments from webhooks over raw bytes and stays idempotent', async () => {
    const today = new Date().toISOString().slice(0, 10);

    const created = await customerAgent
      .post('/api/v1/customer/orders')
      .send({
        serviceType: 'ONLY_IRON',
        washingMethod: 'NONE',
        addressId,
        scheduledSlotId: slotId,
        scheduledDate: today,
        items: [{ garmentCategoryId: shirtId, quantity: 2 }],
        idempotencyKey: `webhook-order-${Date.now()}-${Math.random()}`,
      })
      .expect(201);

    const orderId = created.body.order.id;

    const payInit = await customerAgent
      .post('/api/v1/payments/initiate')
      .send({ orderId })
      .expect(200);

    // A webhook without a signature is rejected.
    const unsigned = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ event: 'payment.captured' }))
      .expect(400);
    expect(unsigned.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    const entity = {
      id: 'pay_webhook_1',
      order_id: payInit.body.providerOrderId,
      amount: payInit.body.amountInr * 100,
      currency: 'INR',
    };

    // A signed webhook whose amount disagrees with the payment is rejected and
    // must not mark the payment captured.
    const wrongAmount = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'dev-mock-webhook-signature')
      .send(
        JSON.stringify({
          event: 'payment.captured',
          payload: { payment: { entity: { ...entity, amount: entity.amount - 100 } } },
        }),
      )
      .expect(400);
    expect(wrongAmount.body.error.code).toBe('PAYMENT_AMOUNT_MISMATCH');

    const untouched = await prisma.payment.findUnique({ where: { id: payInit.body.paymentId } });
    expect(untouched?.status).toBe('CREATED');

    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity } },
    });

    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'dev-mock-webhook-signature')
      .send(raw)
      .expect(200);

    const captured = await prisma.payment.findUnique({ where: { id: payInit.body.paymentId } });
    expect(captured?.status).toBe('CAPTURED');
    expect(captured?.rawPayloadJson).toBe(raw);

    const updatedOrder = await prisma.order.findUnique({ where: { id: orderId } });
    expect(updatedOrder?.status).toBe('AWAITING_ASSIGNMENT');

    // Replaying the same webhook must not duplicate side effects.
    await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'dev-mock-webhook-signature')
      .send(raw)
      .expect(200);

    expect(
      await prisma.orderStatusHistory.count({ where: { orderId, toStatus: 'CONFIRMED' } }),
    ).toBe(1);
    expect(
      await prisma.notification.count({ where: { relatedOrderId: orderId, type: 'ORDER_CONFIRMED' } }),
    ).toBe(1);
    expect(
      await prisma.otpRecord.count({ where: { orderId, purpose: 'ORDER_ARRIVAL' } }),
    ).toBe(1);
  });
});

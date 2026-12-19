import { prisma } from '../lib/prisma';
import { generateOtpCode, hashOtpCode, sendOtpSms, verifyOtpHash } from '../adapters/otp.adapter';
import { BadRequestError } from '../lib/errors';

export async function issueOtp(params: {
  purpose: 'LOGIN' | 'ORDER_ARRIVAL';
  phone?: string;
  orderId?: string;
  ttlMinutes?: number;
}) {
  const code = generateOtpCode();
  const codeHash = hashOtpCode(code);
  const expiresAt = new Date(Date.now() + (params.ttlMinutes ?? 10) * 60 * 1000);

  // Invalidate previous unused OTPs for the same phone/order & purpose
  await prisma.otpRecord.updateMany({
    where: {
      purpose: params.purpose,
      ...(params.phone ? { phone: params.phone } : {}),
      ...(params.orderId ? { orderId: params.orderId } : {}),
      isUsed: false,
    },
    data: { isUsed: true },
  });

  const record = await prisma.otpRecord.create({
    data: {
      purpose: params.purpose,
      phone: params.phone ?? null,
      orderId: params.orderId ?? null,
      codeHash,
      expiresAt,
      maxAttempts: 5,
    },
  });

  let sendResult = { delivered: true, provider: 'INTERNAL', devCode: undefined as string | undefined };
  if (params.phone) {
    const res = await sendOtpSms(params.phone, code, params.purpose);
    sendResult = { delivered: res.delivered, provider: res.provider, devCode: res.devCode };
  } else if (process.env.NODE_ENV !== 'production' && process.env.DEV_OTP_MODE === 'true') {
    sendResult.devCode = code;
  }

  return {
    otpId: record.id,
    expiresAt,
    ...sendResult,
  };
}

export async function verifyOtp(params: {
  purpose: 'LOGIN' | 'ORDER_ARRIVAL';
  phone?: string;
  orderId?: string;
  code: string;
  verifiedByUserId?: string;
}) {
  const record = await prisma.otpRecord.findFirst({
    where: {
      purpose: params.purpose,
      ...(params.phone ? { phone: params.phone } : {}),
      ...(params.orderId ? { orderId: params.orderId } : {}),
      isUsed: false,
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!record) {
    throw new BadRequestError('No active OTP found. Please request a new OTP.', 'OTP_NOT_FOUND');
  }

  if (record.expiresAt.getTime() < Date.now()) {
    await prisma.otpRecord.update({ where: { id: record.id }, data: { isUsed: true } });
    throw new BadRequestError('OTP has expired. Please request a new OTP.', 'OTP_EXPIRED');
  }

  if (record.attempts >= record.maxAttempts) {
    await prisma.otpRecord.update({ where: { id: record.id }, data: { isUsed: true } });
    throw new BadRequestError('Maximum OTP attempts exceeded.', 'OTP_MAX_ATTEMPTS');
  }

  const valid = verifyOtpHash(params.code, record.codeHash);
  if (!valid) {
    await prisma.otpRecord.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    throw new BadRequestError('Invalid OTP code.', 'OTP_INVALID');
  }

  await prisma.otpRecord.update({
    where: { id: record.id },
    data: {
      isUsed: true,
      verifiedAt: new Date(),
      verifiedByUserId: params.verifiedByUserId ?? null,
    },
  });

  return true;
}

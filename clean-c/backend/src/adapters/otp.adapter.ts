import crypto from 'node:crypto';
import { env } from '../config/env';
import { logger } from '../lib/logger';

export interface OtpSendResult {
  delivered: boolean;
  provider: string;
  devCode?: string;
}

export function generateOtpCode(): string {
  if (env.devOtpEnabled) {
    return env.DEV_OTP_CODE;
  }
  return String(crypto.randomInt(100000, 999999));
}

export function hashOtpCode(code: string): string {
  return crypto.createHmac('sha256', env.JWT_SECRET).update(code).digest('hex');
}

export function verifyOtpHash(code: string, expectedHash: string): boolean {
  const actual = hashOtpCode(code);
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function sendOtpSms(phone: string, code: string, purpose: string): Promise<OtpSendResult> {
  if (env.devOtpEnabled) {
    logger.info('DEV_OTP_MODE active: OTP generated (not sent via SMS)', {
      phone: phone.slice(-4).padStart(phone.length, '*'),
      purpose,
    });
    return { delivered: true, provider: 'DEV_OTP_MODE', devCode: code };
  }

  // Replaceable production SMS gateway hook (e.g., MSG91 / Twilio / Fast2SMS)
  logger.warn('No production SMS provider configured; OTP not dispatched externally', {
    provider: env.SMS_PROVIDER,
    purpose,
  });
  return { delivered: false, provider: env.SMS_PROVIDER };
}

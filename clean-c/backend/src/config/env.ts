import 'dotenv/config';
import { z } from 'zod';

const DEV_FALLBACK_JWT_SECRET = 'clean-c-local-dev-secret-key-min-32-chars';
const PRODUCTION_MIN_JWT_SECRET_LENGTH = 32;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1).default('file:./dev.db'),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default('7d'),
  DEV_OTP_MODE: z.string().optional().default('false'),
  DEV_OTP_CODE: z.string().optional().default('123456'),
  DEV_MOCK_PAYMENT: z.string().optional().default('false'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  GOOGLE_MAPS_API_KEY: z.string().optional().default(''),
  SMS_PROVIDER: z.string().optional().default('dev'),
  EMAIL_PROVIDER: z.string().optional().default('dev'),
  WHATSAPP_PROVIDER: z.string().optional().default('dev'),
});

/**
 * Resolves the JWT signing secret.
 *
 * In development/test a known fallback keeps local setup frictionless. In
 * production the fallback is never acceptable: an unset, blank, reused, or
 * short secret would let anyone mint valid session tokens, so startup fails
 * instead of silently running with a guessable key.
 */
export function resolveJwtSecret(input: { nodeEnv: string; jwtSecret?: string }): string {
  const provided = input.jwtSecret?.trim();

  if (input.nodeEnv === 'production') {
    if (
      !provided ||
      provided === DEV_FALLBACK_JWT_SECRET ||
      provided.length < PRODUCTION_MIN_JWT_SECRET_LENGTH
    ) {
      throw new Error(
        `JWT_SECRET must be set to a unique value of at least ${PRODUCTION_MIN_JWT_SECRET_LENGTH} characters in production.`,
      );
    }
    return provided;
  }

  return provided || DEV_FALLBACK_JWT_SECRET;
}

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;
const isProduction = raw.NODE_ENV === 'production';

let jwtSecret: string;
try {
  jwtSecret = resolveJwtSecret({ nodeEnv: raw.NODE_ENV, jwtSecret: raw.JWT_SECRET });
} catch (error) {
  console.error('Invalid environment configuration:', (error as Error).message);
  process.exit(1);
}

// Security guard: never allow dev OTP or mock payment in production.
export const env = {
  ...raw,
  JWT_SECRET: jwtSecret,
  isProduction,
  isTest: raw.NODE_ENV === 'test',
  devOtpEnabled: !isProduction && raw.DEV_OTP_MODE === 'true',
  devMockPaymentEnabled: !isProduction && raw.DEV_MOCK_PAYMENT === 'true',
  razorpayConfigured: Boolean(raw.RAZORPAY_KEY_ID && raw.RAZORPAY_KEY_SECRET),
  mapsConfigured: Boolean(raw.GOOGLE_MAPS_API_KEY),
};

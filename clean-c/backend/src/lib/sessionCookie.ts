import type { CookieOptions } from 'express';
import { env } from '../config/env';

export const SESSION_COOKIE_NAME = 'clean_c_token';

/** Seven days, matching the default `JWT_EXPIRES_IN`. */
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/',
  };
}

export function sessionCookieOptions(): CookieOptions {
  return {
    ...baseCookieOptions(),
    maxAge: SESSION_MAX_AGE_MS,
  };
}

export function clearSessionCookieOptions(): CookieOptions {
  // `clearCookie` ignores maxAge/expires, but `secure`, `sameSite`, and `path`
  // must match the original cookie or browsers may keep it.
  return baseCookieOptions();
}

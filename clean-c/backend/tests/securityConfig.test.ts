import { describe, expect, it } from 'vitest';
import { resolveJwtSecret } from '../src/config/env';

const DEV_FALLBACK = 'clean-c-local-dev-secret-key-min-32-chars';

describe('JWT secret configuration', () => {
  it('uses the documented dev fallback outside production', () => {
    expect(resolveJwtSecret({ nodeEnv: 'development' })).toBe(DEV_FALLBACK);
    expect(resolveJwtSecret({ nodeEnv: 'test', jwtSecret: '   ' })).toBe(DEV_FALLBACK);
  });

  it('accepts a strong production secret', () => {
    const secret = 'a'.repeat(48);
    expect(resolveJwtSecret({ nodeEnv: 'production', jwtSecret: secret })).toBe(secret);
  });

  it('refuses to start in production without a secret', () => {
    expect(() => resolveJwtSecret({ nodeEnv: 'production' })).toThrow(/JWT_SECRET/);
    expect(() => resolveJwtSecret({ nodeEnv: 'production', jwtSecret: '   ' })).toThrow(/JWT_SECRET/);
  });

  it('refuses the dev fallback and short secrets in production', () => {
    expect(() =>
      resolveJwtSecret({ nodeEnv: 'production', jwtSecret: DEV_FALLBACK }),
    ).toThrow(/JWT_SECRET/);
    expect(() =>
      resolveJwtSecret({ nodeEnv: 'production', jwtSecret: 'too-short' }),
    ).toThrow(/at least 32 characters/);
  });
});

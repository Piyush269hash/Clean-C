const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'otp',
  'code',
  'token',
  'secret',
  'authorization',
  'cookie',
  'razorpay_signature',
  'key_secret',
]);

function redactObject(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(redactObject);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v);
      }
    }
    return out;
  }
  return value;
}

export const logger = {
  info(message: string, meta?: unknown) {
    const entry = {
      level: 'info',
      timestamp: new Date().toISOString(),
      message,
      ...(meta ? { meta: redactObject(meta) } : {}),
    };
    console.log(JSON.stringify(entry));
  },
  warn(message: string, meta?: unknown) {
    const entry = {
      level: 'warn',
      timestamp: new Date().toISOString(),
      message,
      ...(meta ? { meta: redactObject(meta) } : {}),
    };
    console.warn(JSON.stringify(entry));
  },
  error(message: string, meta?: unknown) {
    const entry = {
      level: 'error',
      timestamp: new Date().toISOString(),
      message,
      ...(meta ? { meta: redactObject(meta) } : {}),
    };
    console.error(JSON.stringify(entry));
  },
};

import { describe, expect, it } from 'vitest';
import { signWebhookPayload } from '../src/adapters/payment.adapter';

describe('Webhook signature bytes', () => {
  it('signs the exact received bytes, not a re-serialized body', () => {
    const raw = '{\n  "event": "payment.captured",\n  "payload": { "payment": { "entity": { "id": "pay_1" } } }\n}';
    const reserialized = JSON.stringify(JSON.parse(raw));

    expect(reserialized).not.toBe(raw);
    expect(signWebhookPayload('whsec_test', raw)).not.toBe(
      signWebhookPayload('whsec_test', reserialized),
    );
  });

  it('produces the same digest for the same bytes as a string or a Buffer', () => {
    const raw = '{"event":"payment.captured"}';

    expect(signWebhookPayload('whsec_test', Buffer.from(raw, 'utf8'))).toBe(
      signWebhookPayload('whsec_test', raw),
    );
  });
});

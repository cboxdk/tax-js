import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CboxTax, WebhookSignatureError, verifyWebhook } from '../src/index.js';

const secret = 'whsec_4cJ2kq9XbL0mPz7RtY1aVw8sD3fG6hJk';
const now = 1_790_000_000;
const payload = JSON.stringify({
  id: 'txevt_1',
  object: 'event',
  type: 'transaction.created',
  livemode: false,
  api_version: '2026-09-23',
  created_at: '2026-09-23T10:00:00Z',
  data: { object: { id: 'txn_1', object: 'transaction', totals: { net: '100.00', tax: '25.00', gross: '125.00' } } },
});

/** Signs the way the API does: HMAC-SHA256 over "t.body", hex. Independent of the SDK. */
function sign(body: string, t = now, key = secret): string {
  return `t=${t},v1=${createHmac('sha256', key).update(`${t}.${body}`).digest('hex')}`;
}

async function reason(promise: Promise<unknown>): Promise<string> {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(WebhookSignatureError);
  return (error as WebhookSignatureError).reason;
}

describe('webhook verification', () => {
  it('accepts a genuine delivery and returns the event', async () => {
    const event = await verifyWebhook({ payload, signature: sign(payload), secret, now });
    expect(event.id).toBe('txevt_1');
    expect(event.type).toBe('transaction.created');
    expect(event.api_version).toBe('2026-09-23');
  });

  it('reads the header from Headers or a Node header bag, and works via the client', async () => {
    const headers = new Headers({ 'X-Cbox-Signature': sign(payload) });
    await expect(verifyWebhook({ payload, headers, secret, now })).resolves.toMatchObject({ id: 'txevt_1' });

    const bag = { 'x-cbox-signature': sign(payload), 'content-type': 'application/json' };
    const tax = new CboxTax({ apiKey: 'sk_test_1', fetch: async () => new Response() });
    await expect(tax.webhooks.verify({ payload: new TextEncoder().encode(payload), headers: bag, secret, now })).resolves.toMatchObject({ id: 'txevt_1' });
  });

  it('rejects a tampered body', async () => {
    const tampered = payload.replace('"25.00"', '"0.00"');
    expect(await reason(verifyWebhook({ payload: tampered, signature: sign(payload), secret, now }))).toBe('signature_mismatch');
  });

  it('rejects the wrong secret', async () => {
    expect(await reason(verifyWebhook({ payload, signature: sign(payload), secret: 'whsec_other', now }))).toBe('signature_mismatch');
  });

  it('rejects a timestamp outside the tolerance, in either direction', async () => {
    expect(await reason(verifyWebhook({ payload, signature: sign(payload, now - 301), secret, now }))).toBe('timestamp_outside_tolerance');
    expect(await reason(verifyWebhook({ payload, signature: sign(payload, now + 301), secret, now }))).toBe('timestamp_outside_tolerance');
    await expect(verifyWebhook({ payload, signature: sign(payload, now - 299), secret, now })).resolves.toBeTruthy();
    await expect(verifyWebhook({ payload, signature: sign(payload, now - 3000), secret, now, tolerance: 3600 })).resolves.toBeTruthy();
  });

  it('binds the timestamp into the signature', async () => {
    const replayed = sign(payload, now - 1000).replace(`t=${now - 1000}`, `t=${now}`);
    expect(await reason(verifyWebhook({ payload, signature: replayed, secret, now }))).toBe('signature_mismatch');
  });

  it('rejects a missing or malformed header', async () => {
    expect(await reason(verifyWebhook({ payload, signature: null, secret, now }))).toBe('missing_header');
    expect(await reason(verifyWebhook({ payload, headers: {}, secret, now }))).toBe('missing_header');
    expect(await reason(verifyWebhook({ payload, signature: 'garbage', secret, now }))).toBe('malformed_header');
    expect(await reason(verifyWebhook({ payload, signature: `t=${now}`, secret, now }))).toBe('malformed_header');
    expect(await reason(verifyWebhook({ payload, signature: `t=${now},v1=zz`, secret, now }))).toBe('malformed_header');
  });

  it('accepts any of several secrets and any of several signatures, for rotation', async () => {
    const both = `${sign(payload, now, 'whsec_old')},v1=${sign(payload).split('v1=')[1]}`;
    await expect(verifyWebhook({ payload, signature: both, secret: ['whsec_old'], now })).resolves.toBeTruthy();
    await expect(verifyWebhook({ payload, signature: sign(payload), secret: ['whsec_old', secret], now })).resolves.toBeTruthy();
  });

  it('rejects a signed body that is not an event', async () => {
    expect(await reason(verifyWebhook({ payload: 'not json', signature: sign('not json'), secret, now }))).toBe('invalid_payload');
    expect(await reason(verifyWebhook({ payload: '{"a":1}', signature: sign('{"a":1}'), secret, now }))).toBe('invalid_payload');
  });

  it('refuses a parsed object instead of the raw body', async () => {
    await expect(verifyWebhook({ payload: JSON.parse(payload) as string, signature: sign(payload), secret, now })).rejects.toThrow(TypeError);
  });
});

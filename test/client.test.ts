import { describe, expect, it } from 'vitest';
import {
  API_VERSION,
  ApiError,
  CboxTax,
  ConnectionError,
  ReferenceConflictError,
  InvalidRequestError,
  RateLimitError,
  RefusedError,
  ServiceUnavailableError,
} from '../src/index.js';
import { FakeApi, apiError, json } from './helpers.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const basket = {
  seller: 'sel_1',
  customer: { type: 'consumer' as const, address: { country: 'DK' } },
  currency: 'DKK',
  lines: [{ id: '1', amount: '100.00' }],
};

describe('configuration', () => {
  it('sends the key as a bearer token to the default base URL', async () => {
    const api = new FakeApi().reply(json({ id: 'sel_1', object: 'seller' }));
    await api.client().sellers.retrieve('sel_1');

    expect(api.last.url.toString()).toBe('https://api.cboxtax.com/v1/sellers/sel_1');
    expect(api.last.headers.get('authorization')).toBe('Bearer sk_test_123');
    expect(api.last.headers.get('accept')).toBe('application/json');
    expect(api.last.headers.has('cboxtax-environment')).toBe(false);
    expect(api.last.headers.get('cboxtax-version')).toBe(API_VERSION);
  });

  it('can pin another API version, or send none', async () => {
    const api = new FakeApi();
    await api.client({ apiVersion: '2027-01-01' }).sellers.retrieve('sel_1');
    expect(api.last.headers.get('cboxtax-version')).toBe('2027-01-01');
    await api.client({ apiVersion: null }).sellers.retrieve('sel_1');
    expect(api.last.headers.has('cboxtax-version')).toBe(false);
  });

  it('sends Cboxtax-Environment for token auth, and honours a custom base URL', async () => {
    const api = new FakeApi();
    await api.client({ apiKey: 'eyJ.token', environment: 'test', baseUrl: 'http://localhost:8140/' }).sellers.retrieve('sel_1');

    expect(api.last.url.toString()).toBe('http://localhost:8140/v1/sellers/sel_1');
    expect(api.last.headers.get('authorization')).toBe('Bearer eyJ.token');
    expect(api.last.headers.get('cboxtax-environment')).toBe('test');
  });

  it('refuses to start without a key', () => {
    expect(() => new CboxTax({ apiKey: '' })).toThrow(TypeError);
  });

  it('encodes path parameters and drops undefined query values', async () => {
    const api = new FakeApi();
    const tax = api.client();
    await tax.transactions.retrieveByReference('INV/2026 #1');
    expect(api.last.url.pathname).toBe('/v1/transactions/by-reference/INV%2F2026%20%231');

    await tax.transactions.list({ seller: 'sel_1', limit: 5 });
    expect(api.last.url.search).toBe('?seller=sel_1&limit=5');
  });

  it('attaches the request id and response metadata without polluting the body', async () => {
    const api = new FakeApi().reply(json({ id: 'calc_1', object: 'calculation' }, 201, { 'request-id': 'req_abc' }));
    const calc = await api.client().calculations.create(basket);

    expect(calc.id).toBe('calc_1');
    expect(calc.requestId).toBe('req_abc');
    expect(calc.lastResponse.status).toBe(201);
    expect(JSON.parse(JSON.stringify(calc))).toEqual({ id: 'calc_1', object: 'calculation' });
    expect(Object.keys(calc)).toEqual(['id', 'object']);
  });

  it('reports a replayed idempotent answer', async () => {
    const api = new FakeApi().reply(json({ id: 'txn_1' }, 200, { 'idempotent-replayed': 'true' }));
    const txn = await api.client().calculations.finalize('calc_1', { reference: 'INV-1' });
    expect(txn.lastResponse.idempotentReplayed).toBe(true);
    expect(txn.lastResponse.status).toBe(200);
  });

  it('returns health on 503 instead of throwing', async () => {
    const api = new FakeApi().reply(
      json({ object: 'health', status: 'unavailable', release: null, release_published_at: null, engine: 'x', time: '2026-09-23T00:00:00Z' }, 503),
    );
    const health = await api.client().meta.health();
    expect(health.status).toBe('unavailable');
    expect(api.requests).toHaveLength(1);
  });

  it('keeps amounts as strings', async () => {
    const api = new FakeApi().reply(json({ totals: { net: '100.00', tax: '25.00', gross: '125.00' } }, 201));
    const calc = await api.client().calculations.create(basket);
    expect(calc.totals.tax).toBe('25.00');
    expect(JSON.parse(api.last.body ?? '{}').lines[0].amount).toBe('100.00');
  });
});

describe('idempotency keys', () => {
  it('generates a UUID v4 for POST, PATCH and DELETE, and none for GET', async () => {
    const api = new FakeApi();
    const tax = api.client();

    await tax.calculations.create(basket);
    const post = api.last.headers.get('idempotency-key');
    await tax.sellers.update('sel_1', { name: 'Acme' });
    const patch = api.last.headers.get('idempotency-key');
    await tax.customers.delete('cus_1');
    const del = api.last.headers.get('idempotency-key');
    await tax.sellers.retrieve('sel_1');

    expect(post).toMatch(UUID_V4);
    expect(patch).toMatch(UUID_V4);
    expect(del).toMatch(UUID_V4);
    expect(new Set([post, patch, del]).size).toBe(3);
    expect(api.last.headers.has('idempotency-key')).toBe(false);
  });

  it("uses the caller's key", async () => {
    const api = new FakeApi();
    const txn = await api.client().calculations.finalize('calc_1', { reference: 'INV-1' }, { idempotencyKey: 'finalize-INV-1' });
    expect(api.last.headers.get('idempotency-key')).toBe('finalize-INV-1');
    expect(txn.lastResponse.idempotencyKey).toBe('finalize-INV-1');
  });

  it('takes a key passed as a header, in any case', async () => {
    const api = new FakeApi();
    await api.client().calculations.create(basket, { headers: { 'idempotency-key': 'from-header' } });
    expect(api.last.headers.get('idempotency-key')).toBe('from-header');
  });

  it('can be switched off', async () => {
    const api = new FakeApi();
    await api.client({ autoIdempotencyKeys: false }).calculations.create(basket);
    expect(api.last.headers.has('idempotency-key')).toBe(false);
  });
});

describe('retries', () => {
  it('retries a network error with the same key and the same body', async () => {
    const api = new FakeApi().reply(new TypeError('fetch failed'), json({ id: 'calc_1' }, 201));
    const calc = await api.client().calculations.create(basket);

    expect(calc.id).toBe('calc_1');
    expect(api.requests).toHaveLength(2);
    const [first, second] = api.requests;
    expect(second!.headers.get('idempotency-key')).toBe(first!.headers.get('idempotency-key'));
    expect(second!.body).toBe(first!.body);
    expect(api.sleeps).toHaveLength(1);
  });

  it('honours Retry-After on 429', async () => {
    const api = new FakeApi().reply(
      apiError(429, { type: 'rate_limited', detail: 'Slow down.', retry_after: 3 }, { 'retry-after': '3' }),
      json({ id: 'sel_1' }),
    );
    await api.client().sellers.retrieve('sel_1');
    expect(api.sleeps).toEqual([3000]);
  });

  it('retries 409 idempotency_in_progress but never idempotency_conflict', async () => {
    const inProgress = new FakeApi().reply(
      apiError(409, { type: 'idempotency_in_progress', detail: 'Still running.', param: 'Idempotency-Key' }),
      json({ id: 'txn_1' }, 201),
    );
    await inProgress.client().calculations.finalize('calc_1', { reference: 'INV-1' });
    expect(inProgress.requests).toHaveLength(2);

    const conflict = new FakeApi().reply(
      apiError(409, { type: 'reference_conflict', detail: 'Reference in use.', param: 'reference', transaction: 'txn_9' }),
    );
    const error = await conflict.client().calculations.finalize('calc_1', { reference: 'INV-1' }).catch((e: unknown) => e);
    expect(conflict.requests).toHaveLength(1);
    expect(error).toBeInstanceOf(ReferenceConflictError);
    expect((error as ReferenceConflictError).transaction).toBe('txn_9');
  });

  it('retries 5xx with exponential backoff and gives up after maxRetries', async () => {
    const api = new FakeApi().reply(
      apiError(500, { type: 'api_error', detail: 'Oops.' }),
      apiError(502, { type: 'api_error', detail: 'Oops.' }),
      apiError(500, { type: 'api_error', detail: 'Oops.' }),
    );
    const error = await api.client().sellers.retrieve('sel_1').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(api.requests).toHaveLength(3);
    expect(api.sleeps).toHaveLength(2);
    expect(api.sleeps[0]).toBeGreaterThanOrEqual(250);
    expect(api.sleeps[0]).toBeLessThanOrEqual(500);
    expect(api.sleeps[1]).toBeGreaterThanOrEqual(500);
    expect(api.sleeps[1]).toBeLessThanOrEqual(1000);
  });

  it('does not retry a refusal, a bad request, or a misconfigured service', async () => {
    for (const [status, type, Class] of [
      [422, 'refused', RefusedError],
      [400, 'invalid_request', InvalidRequestError],
      [503, 'service_misconfigured', ServiceUnavailableError],
    ] as const) {
      const api = new FakeApi().reply(apiError(status, { type, detail: 'No.' }));
      const error = await api.client().calculations.create(basket).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Class);
      expect(api.requests).toHaveLength(1);
    }
  });

  it('does not retry a write that carries no idempotency key', async () => {
    const api = new FakeApi().reply(new TypeError('fetch failed'));
    const error = await api.client({ autoIdempotencyKeys: false }).calculations.create(basket).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConnectionError);
    expect((error as ConnectionError).status).toBeNull();
    expect(api.requests).toHaveLength(1);
  });

  it('respects maxRetries per request', async () => {
    const api = new FakeApi().reply(apiError(500, { type: 'api_error', detail: 'Oops.' }));
    await expect(api.client().sellers.retrieve('sel_1', { maxRetries: 0 })).rejects.toBeInstanceOf(ApiError);
    expect(api.requests).toHaveLength(1);
  });

  it('times out an attempt as a ConnectionError and retries it', async () => {
    let calls = 0;
    const hanging: typeof fetch = (_input, init) => {
      calls++;
      if (calls === 2) {
        return Promise.resolve(json({ id: 'sel_1' }));
      }
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    };
    const tax = new CboxTax({ apiKey: 'sk_test_1', fetch: hanging, timeout: 10, sleep: async () => {} });
    const seller = await tax.sellers.retrieve('sel_1');
    expect(seller.id).toBe('sel_1');
    expect(calls).toBe(2);
  });

  it("stops when the caller's signal aborts, without retrying", async () => {
    let calls = 0;
    const hanging: typeof fetch = (_input, init) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    };
    const controller = new AbortController();
    const tax = new CboxTax({ apiKey: 'sk_test_1', fetch: hanging, sleep: async () => {} });
    const pending = tax.sellers.retrieve('sel_1', { signal: controller.signal });
    controller.abort(new Error('user cancelled'));
    await expect(pending).rejects.toThrow('user cancelled');
    expect(calls).toBe(1);
  });

  it('caps an absurd Retry-After', async () => {
    const api = new FakeApi().reply(
      apiError(429, { type: 'rate_limited', detail: 'Slow down.' }, { 'retry-after': '3600' }),
      json({}),
    );
    await api.client().sellers.retrieve('sel_1');
    expect(api.sleeps).toEqual([60_000]);
  });

  it('exposes retryAfter when the retries run out', async () => {
    const api = new FakeApi().reply(apiError(429, { type: 'rate_limited', detail: 'Slow down.', retry_after: 7 }, { 'retry-after': '7' }));
    const error = await api.client({ maxRetries: 0 }).sellers.retrieve('sel_1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAfter).toBe(7);
  });
});

describe('imports', () => {
  it('uploads multipart with a boundary that is stable across retries', async () => {
    const api = new FakeApi().reply(new TypeError('fetch failed'), json({ id: 'tximp_1', object: 'import' }, 202));
    const imp = await api.client().imports.create({ file: 'date,amount\n2026-01-01,10.00\n', seller: 'sel_1', dry_run: true });

    expect(imp.id).toBe('tximp_1');
    const [first, second] = api.requests;
    const type = first!.headers.get('content-type') ?? '';
    expect(type).toMatch(/^multipart\/form-data; boundary=cboxtax-[0-9a-f]{32}$/);
    expect(second!.headers.get('content-type')).toBe(type);
    expect(second!.body).toBe(first!.body);

    const boundary = type.split('boundary=')[1];
    expect(first!.body).toContain(`--${boundary}\r\nContent-Disposition: form-data; name="seller"\r\n\r\nsel_1\r\n`);
    expect(first!.body).toContain('name="dry_run"\r\n\r\n1\r\n');
    expect(first!.body).toContain('name="file"; filename="import.csv"\r\nContent-Type: text/csv\r\n\r\ndate,amount\n2026-01-01,10.00\n\r\n');
    expect(first!.body?.endsWith(`--${boundary}--\r\n`)).toBe(true);
  });

  it('accepts bytes and a file name', async () => {
    const api = new FakeApi();
    await api.client().imports.create({ file: new TextEncoder().encode('a,b\n'), filename: 'q3.csv', seller: 'sel_1' });
    expect(api.last.body).toContain('filename="q3.csv"');
    expect(api.last.body).toContain('\r\n\r\na,b\n\r\n');
    expect(api.last.body).not.toContain('dry_run');
  });
});

import { describe, expect, it } from 'vitest';
import {
  ApiError,
  AuthenticationError,
  CboxTaxError,
  IdempotencyError,
  ReferenceConflictError,
  InvalidRequestError,
  NotFoundError,
  PermissionError,
  PlanLimitError,
  RateLimitError,
  RefusedError,
  ServiceUnavailableError,
  TaxIdUnverifiedError,
} from '../src/index.js';
import { FakeApi, apiError } from './helpers.js';

async function failWith(status: number, error: Record<string, unknown>, headers: Record<string, string> = {}) {
  const api = new FakeApi().reply(apiError(status, error, headers));
  return api
    .client({ maxRetries: 0 })
    .calculations.create({ seller: 'sel_1', customer: 'cus_1', currency: 'EUR', lines: [{ id: '1', amount: '1.00' }] })
    .then(
      () => {
        throw new Error('expected a rejection');
      },
      (e: unknown) => e as CboxTaxError,
    );
}

describe('error mapping', () => {
  it.each([
    [400, 'invalid_request', InvalidRequestError],
    [405, 'method_not_allowed', InvalidRequestError],
    [401, 'authentication_required', AuthenticationError],
    [401, 'invalid_api_key', AuthenticationError],
    [401, 'invalid_token', AuthenticationError],
    [402, 'plan_limit_reached', PlanLimitError],
    [403, 'insufficient_scope', PermissionError],
    [403, 'no_organization', PermissionError],
    [404, 'not_found', NotFoundError],
    [409, 'idempotency_conflict', IdempotencyError],
    [409, 'idempotency_in_progress', IdempotencyError],
    [409, 'reference_conflict', ReferenceConflictError],
    [422, 'refused', RefusedError],
    [429, 'rate_limited', RateLimitError],
    [503, 'tax_id_unverified', TaxIdUnverifiedError],
    [503, 'source_unavailable', ServiceUnavailableError],
    [503, 'service_misconfigured', ServiceUnavailableError],
    [500, 'api_error', ApiError],
  ] as const)('%i %s → %o', async (status, type, Class) => {
    const error = await failWith(status, { type, detail: `A ${type}.` });
    expect(error).toBeInstanceOf(Class);
    expect(error).toBeInstanceOf(CboxTaxError);
    expect(error.type).toBe(type);
    expect(error.status).toBe(status);
    expect(error.message).toBe(`A ${type}.`);
    expect(error.requestId).toBe('req_err');
    expect(error.docs).toBe(`https://docs.cboxtax.com/guides/errors#${type}`);
    expect(error.name).toBe(Class.name);
  });

  it('carries a refusal’s reason, remedy, callerCanClose and param', async () => {
    const error = await failWith(422, {
      type: 'refused',
      detail: 'A US destination needs a state.',
      param: 'customer.address.subdivision',
      reason: 'subdivision_required',
      remedy: 'Send customer.address.subdivision, such as US-WA.',
      caller_can_close: true,
    });
    expect(error).toBeInstanceOf(RefusedError);
    const refused = error as RefusedError;
    expect(refused.reason).toBe('subdivision_required');
    expect(refused.remedy).toBe('Send customer.address.subdivision, such as US-WA.');
    expect(refused.callerCanClose).toBe(true);
    expect(refused.param).toBe('customer.address.subdivision');
    expect(refused.raw?.reason).toBe('subdivision_required');
  });

  it('carries the required scope, the registry and the retry delay', async () => {
    const scope = (await failWith(403, { type: 'insufficient_scope', detail: 'No.', required_scope: 'transactions:write' })) as PermissionError;
    expect(scope.requiredScope).toBe('transactions:write');

    const unverified = (await failWith(503, { type: 'tax_id_unverified', detail: 'VIES is down.', param: 'tax_id', source: 'vies' })) as TaxIdUnverifiedError;
    expect(unverified.source).toBe('vies');

    const limited = (await failWith(429, { type: 'rate_limited', detail: 'Slow.', retry_after: 2 })) as RateLimitError;
    expect(limited.retryAfter).toBe(2);
  });

  it('maps an unknown type by status and keeps it', async () => {
    const error = await failWith(403, { type: 'brand_new_type', detail: 'New.' });
    expect(error).toBeInstanceOf(PermissionError);
    expect(error.type).toBe('brand_new_type');
  });

  it('survives a non-JSON error body and takes the request id from the header', async () => {
    const api = new FakeApi().reply(new Response('<html>Bad gateway</html>', { status: 502, headers: { 'request-id': 'req_hdr' } }));
    const error = (await api.client({ maxRetries: 0 }).sellers.retrieve('sel_1').catch((e: unknown) => e)) as CboxTaxError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.type).toBe('api_error');
    expect(error.requestId).toBe('req_hdr');
    expect(error.raw).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { FakeApi, json, list } from './helpers.js';

const txn = (id: string) => ({ id, object: 'transaction' });

describe('pagination', () => {
  it('awaits to the first page', async () => {
    const api = new FakeApi().reply(json(list([txn('txn_3'), txn('txn_2')], true), 200, { 'request-id': 'req_p1' }));
    const page = await api.client().transactions.list({ limit: 2 });

    expect(page.data.map((t) => t.id)).toEqual(['txn_3', 'txn_2']);
    expect(page.has_more).toBe(true);
    expect(page.requestId).toBe('req_p1');
    expect(api.requests).toHaveLength(1);
    expect(api.last.url.searchParams.get('starting_after')).toBeNull();
  });

  it('iterates every object across pages with starting_after', async () => {
    const api = new FakeApi().reply(
      json(list([txn('txn_5'), txn('txn_4')], true)),
      json(list([txn('txn_3'), txn('txn_2')], true)),
      json(list([txn('txn_1')], false)),
    );
    const ids: string[] = [];
    for await (const t of api.client().transactions.list({ limit: 2, seller: 'sel_1' })) {
      ids.push(t.id);
    }

    expect(ids).toEqual(['txn_5', 'txn_4', 'txn_3', 'txn_2', 'txn_1']);
    expect(api.requests.map((r) => r.url.searchParams.get('starting_after'))).toEqual([null, 'txn_4', 'txn_2']);
    expect(api.requests.every((r) => r.url.searchParams.get('seller') === 'sel_1' && r.url.searchParams.get('limit') === '2')).toBe(true);
  });

  it('sends nothing until awaited or iterated, and fetches the first page once', async () => {
    const api = new FakeApi().reply(json(list([txn('txn_1')], false)));
    const pending = api.client().transactions.list();
    expect(api.requests).toHaveLength(0);

    await pending;
    const all = await pending.toArray();
    expect(all.map((t) => t.id)).toEqual(['txn_1']);
    expect(api.requests).toHaveLength(1);
  });

  it('paginates nested lists and stops early on break', async () => {
    const api = new FakeApi().reply(json(list([{ id: 'txrev_2' }, { id: 'txrev_1' }], true)));
    for await (const reversal of api.client().transactions.listReversals('txn_1', { limit: 2 })) {
      expect(reversal.id).toBe('txrev_2');
      break;
    }
    expect(api.requests).toHaveLength(1);
    expect(api.last.url.pathname).toBe('/v1/transactions/txn_1/reversals');
  });

  it('walks pages', async () => {
    const api = new FakeApi().reply(json(list([{ id: 'sel_2' }], true)), json(list([{ id: 'sel_1' }], false)));
    const sizes: number[] = [];
    for await (const page of api.client().sellers.list({ limit: 1 }).pages()) {
      sizes.push(page.data.length);
    }
    expect(sizes).toEqual([1, 1]);
  });
});

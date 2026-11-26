import { describe, expectTypeOf, it } from 'vitest';
import type { CboxTax, Calculation, Page, Transaction, WithResponse } from '../src/index.js';

describe('types', () => {
  it('types resource results from the spec', () => {
    type Created = Awaited<ReturnType<CboxTax['calculations']['create']>>;
    expectTypeOf<Created>().toEqualTypeOf<WithResponse<Calculation>>();
    expectTypeOf<Created['totals']['tax']>().toEqualTypeOf<string>();
    expectTypeOf<Created['requestId']>().toEqualTypeOf<string | null>();

    type Listed = Awaited<ReturnType<CboxTax['transactions']['list']>>;
    expectTypeOf<Listed>().toEqualTypeOf<Page<Transaction>>();

    type Body = Parameters<CboxTax['calculations']['create']>[0];
    expectTypeOf<Body['lines'][number]['amount']>().toEqualTypeOf<string>();
  });
});

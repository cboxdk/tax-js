import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { operations, type OperationId } from '../src/index.js';
import { FakeApi } from './helpers.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const spec = process.env['CBOXTAX_SPEC'] ?? `${root}../../openapi/cboxtax.json`;

function matchOperation(method: string, pathname: string): OperationId[] {
  return (Object.keys(operations) as OperationId[]).filter((id) => {
    const op = operations[id];
    const pattern = new RegExp(`^${op.path.replace(/[.]/g, '\\.').replace(/\{[^}]+\}/g, '[^/]+')}$`);
    return op.method === method && pattern.test(pathname);
  });
}

describe('spec coverage', () => {
  it('reaches every operation in the spec through a resource method', async () => {
    const api = new FakeApi();
    const tax = api.client();
    const body = {} as never;

    await tax.meta.health();
    await tax.meta.openApi();
    await tax.sellers.list();
    await tax.sellers.create(body);
    await tax.sellers.retrieve('sel_1');
    await tax.sellers.update('sel_1', body);
    await tax.registrations.list('sel_1');
    await tax.registrations.create('sel_1', body);
    await tax.registrations.update('reg_1', body);
    await tax.registrations.delete('reg_1');
    await tax.calculations.create(body);
    await tax.calculations.retrieve('calc_1');
    await tax.calculations.finalize('calc_1', body);
    await tax.transactions.list();
    await tax.transactions.create(body);
    await tax.transactions.retrieveByReference('INV-1');
    await tax.transactions.retrieve('txn_1');
    await tax.transactions.listReversals('txn_1');
    await tax.transactions.reverse('txn_1');
    await tax.customers.list();
    await tax.customers.create(body);
    await tax.customers.retrieve('cus_1');
    await tax.customers.update('cus_1', body);
    await tax.customers.delete('cus_1');
    await tax.products.list();
    await tax.products.create(body);
    await tax.products.retrieve('txprd_1');
    await tax.products.update('txprd_1', body);
    await tax.products.delete('txprd_1');
    await tax.taxIds.validate(body);
    await tax.taxIds.lookupCompany({ tax_id: 'DK000000000' });
    await tax.webhookEndpoints.list();
    await tax.webhookEndpoints.create(body);
    await tax.webhookEndpoints.retrieve('txwhe_1');
    await tax.webhookEndpoints.update('txwhe_1', body);
    await tax.webhookEndpoints.delete('txwhe_1');
    await tax.events.list();
    await tax.events.retrieve('txevt_1');
    await tax.auditEvents.list();
    await tax.imports.create({ file: 'a\n', seller: 'sel_1' });
    await tax.imports.retrieve('tximp_1');
    await tax.reports.create(body);
    await tax.reports.retrieve('rpt_1');
    await tax.monitoring.list();
    await tax.monitoring.retrieve('US-TX', { seller: 'sel_1' });
    await tax.monitoring.obligations('sel_1');
    await tax.categories.list();
    await tax.lookups.facts({ prefix: 'margin.' });
    await tax.lookups.coverage();
    await tax.registrationRules.retrieve({ country: 'GB' });
    await tax.registrationRules.form('domestic', { country: 'GB' });
    await tax.registrationRules.sellerForm('sel_1', 'domestic', { country: 'GB' });
    await tax.registerLicence.retrieve();
    await tax.registerLicence.reports({ limit: 3 });
    await tax.registerLicence.report({ sellers: 7, period: '2026-10' });

    const hit = new Set<OperationId>();
    for (const request of api.requests) {
      const matches = matchOperation(request.method, request.url.pathname);
      // by-reference also looks like /transactions/{transaction}/…; the literal segment wins.
      const id = matches.length > 1 ? matches.find((m) => !operations[m].path.includes('{transaction}')) : matches[0];
      expect(id, `${request.method} ${request.url.pathname}`).toBeDefined();
      hit.add(id!);
    }
    expect([...hit].sort()).toEqual((Object.keys(operations) as OperationId[]).sort());
  });

  it.skipIf(!existsSync(spec))('generated types are not stale against the spec', () => {
    expect(() =>
      execFileSync(process.execPath, ['scripts/generate.mjs', '--check', `--spec=${spec}`], { cwd: root, stdio: 'pipe' }),
    ).not.toThrow();
  });
});

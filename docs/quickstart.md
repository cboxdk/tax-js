---
title: Quickstart
weight: 1
description: From install to a verified webhook in one read.
---

# Quickstart

```bash
npm install @cboxdk/tax-js
```

```ts
import { CboxTax } from '@cboxdk/tax-js';

const tax = new CboxTax({ apiKey: process.env.CBOXTAX_KEY! });

const seller = await tax.sellers.create({ name: 'Acme ApS', country: 'DK', default_currency: 'DKK' });

const calc = await tax.calculations.create({
  seller: seller.id,
  customer: { type: 'consumer', address: { country: 'DK' } },
  currency: 'DKK',
  lines: [{ id: '1', amount: '100.00' }],
});
// calc.totals → { net: '100.00', tax: '25.00', gross: '125.00' }

const txn = await tax.calculations.finalize(calc.id, { reference: 'INV-0001' });
const credit = await tax.transactions.reverse(txn.id, { reference: 'CN-0001' });
```

Finalizing the same calculation again with the same reference returns the same
transaction (`txn.lastResponse.status === 200`).

Verify a webhook with the **raw** body:

```ts
import { verifyWebhook } from '@cboxdk/tax-js';

const event = await verifyWebhook({ payload: rawBody, headers: request.headers, secret: 'whsec_…' });
```

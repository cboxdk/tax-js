---
title: Preview tax in a browser checkout
weight: 32
description: Use a publishable key to calculate from the browser.
---

# Preview tax in a browser checkout

A publishable key (`pk_…`) can call `calculations.create` and nothing else, so a
checkout page can show tax without a server round trip.

```ts
const tax = new CboxTax({ apiKey: 'pk_live_…' });
const preview = await tax.calculations.create(basket);
render(preview.totals);
```

Finalize on your server, with a secret key, using the calculation id the browser got.

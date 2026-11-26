---
title: Testing
weight: 12
description: Test your integration without the network by passing your own fetch.
---

# Testing

The client takes a `fetch` option, so a test can answer requests itself:

```ts
const fetch: typeof globalThis.fetch = async (input, init) =>
  new Response(JSON.stringify({ id: 'calc_1', object: 'calculation' }), {
    status: 201,
    headers: { 'content-type': 'application/json', 'request-id': 'req_1' },
  });

const tax = new CboxTax({ apiKey: 'sk_test_x', fetch, sleep: async () => {} });
```

`sleep` replaces the wait between retries, so retry tests run instantly.

In test mode the API has sandbox VAT numbers: `{CC}000000000` is always valid,
`{CC}111111111` always invalid, and `{CC}222222222` behaves as if the registry were down.

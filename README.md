# Cbox Tax for JavaScript

The official JavaScript / TypeScript client for Cbox Tax, the
hosted API that calculates VAT, GST and US sales tax and explains every line: the
treatment, the rate, the reason, and the published release the rate came from.

- **Every operation** in the API, as typed resource methods generated from the OpenAPI
  document (`npm run generate` after a spec change).
- **Safe retries.** Every POST/PATCH/DELETE carries an `Idempotency-Key` (UUID v4)
  unless you pass your own, so network errors, `429`, `409 idempotency_in_progress`
  and `5xx` are retried with backoff and jitter, never double-booked.
- **Typed errors** for every `error.type`, with `requestId` on every error and response.
- **Amounts stay strings.** `"100.00"` in, `"25.00"` out. Never a float.
- **Webhook verification** for `X-Cbox-Signature`, on Web Crypto.
- **Zero runtime dependencies.** Built on `fetch`: Node 20+, edge runtimes and browsers.

## Install

```bash
npm install @cboxdk/tax-js
```

## Quickstart

```ts
import { CboxTax, RefusedError } from '@cboxdk/tax-js';

const tax = new CboxTax({ apiKey: process.env.CBOXTAX_KEY! }); // sk_test_… or sk_live_…

// 1. Calculate: a free preview, kept for 90 days.
const calc = await tax.calculations.create({
  seller: 'sel_8f2k1qZ0aB3cD4eF5gH6iJ',
  customer: { type: 'business', address: { country: 'FR', postal_code: '75001' }, tax_id: 'FR12345678901' },
  currency: 'EUR',
  lines: [
    { id: '1', amount: '100.00', category: 'goods.publications.book' },
    { id: '2', amount: '9.00', delivery: 'transport' },
  ],
});
console.log(calc.totals.tax, calc.lines[0]?.reason);

// 2. Finalize: locks exactly the numbers the preview showed.
const txn = await tax.calculations.finalize(calc.id, { reference: 'INV-2026-0042' });

// 3. Reverse: a credit note, in full or per line.
await tax.transactions.reverse(txn.id, { reference: 'CN-2026-0007', lines: [{ id: '1', amount: '40.00' }] });
```

A refusal is a question, not a failure. Answer it; never retry it unchanged:

```ts
try {
  await tax.calculations.create(basket);
} catch (error) {
  if (error instanceof RefusedError) {
    console.log(error.param, error.remedy, error.callerCanClose, error.requestId);
  }
}
```

### 4. Verify a webhook

Pass the **raw** body, not a parsed object.

```ts
import { verifyWebhook } from '@cboxdk/tax-js';

export async function POST(request: Request) {
  const event = await verifyWebhook({
    payload: await request.text(),
    headers: request.headers,
    secret: process.env.CBOXTAX_WEBHOOK_SECRET!, // whsec_…, shown once when the endpoint was created
  });
  if (event.type === 'transaction.created') {
    // …
  }
  return new Response(null, { status: 204 });
}
```

It throws `WebhookSignatureError` (with a `reason`) on a missing or malformed header, a
timestamp more than 300 seconds away, or a signature that does not match.

## Lists

`list()` is awaitable for one page and async-iterable for all of them:

```ts
const page = await tax.transactions.list({ limit: 50 });
for await (const txn of tax.transactions.list({ seller: 'sel_…', tax_date_from: '2026-07-01' })) {
  // follows starting_after for you
}
```

## Options

```ts
new CboxTax({
  apiKey: 'sk_test_…',
  baseUrl: 'https://api.cboxtax.com', // default
  timeout: 60_000,                    // ms per attempt
  maxRetries: 2,
  environment: 'test',                // Cboxtax-Environment, for Cbox ID access tokens
  fetch: customFetch,
});

await tax.calculations.finalize(id, body, { idempotencyKey: `finalize-${orderId}`, timeout: 10_000 });
```

## Documentation

See [docs/](docs/index.md): [quickstart](docs/quickstart.md), [errors](docs/core-concepts/errors.md),
[retries and idempotency](docs/core-concepts/retries-and-idempotency.md),
[webhooks](docs/cookbook/webhooks.md).

## License

MIT. See [LICENSE.md](LICENSE.md).

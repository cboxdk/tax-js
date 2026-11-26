---
title: Retries and idempotency
weight: 22
description: Why every write carries an Idempotency-Key, and what is retried.
---

# Retries and idempotency

Every POST, PATCH and DELETE is sent with an `Idempotency-Key`: yours, if you pass
`{ idempotencyKey }`, otherwise a fresh UUID v4. The API answers the same key and body
with the same response for 24 hours, so a retry can never create a second transaction.

The client retries (default `maxRetries: 2`) only requests that are safe to repeat —
GETs and requests with a key — and only on:

- a network error or timeout (`ConnectionError`);
- `429 rate_limited`, waiting for `Retry-After` (capped at 60 s);
- `409 idempotency_in_progress` (the first attempt is still running);
- any `5xx` except `service_misconfigured`.

Backoff is exponential (0.5 s, 1 s, 2 s … capped at 8 s) with jitter. A refusal, a
`400` or an `idempotency_conflict` is never retried.

The body is encoded once, so a retry sends the same bytes; for an import upload the
multipart boundary is derived from the key for the same reason.

Pass your own key when a retry may happen in another process, such as a queued job:

```ts
await tax.calculations.finalize(calcId, { reference }, { idempotencyKey: `finalize:${orderId}` });
```

`autoIdempotencyKeys: false` turns generation off; writes without a key are then not retried.

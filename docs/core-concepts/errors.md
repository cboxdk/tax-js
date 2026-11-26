---
title: Errors
weight: 21
description: One error class per family, with the request id on every one.
---

# Errors

Every error extends `CboxTaxError` and carries `type`, `detail`, `status`, `param`,
`docs`, `requestId`, `headers` and the `raw` error object.

| Class | `error.type` | Status |
| --- | --- | --- |
| `InvalidRequestError` | `invalid_request`, `method_not_allowed` | 400, 405 |
| `AuthenticationError` | `authentication_required`, `invalid_api_key`, `invalid_token` | 401 |
| `PlanLimitError` | `plan_limit_reached` | 402 |
| `PermissionError` (`requiredScope`) | `insufficient_scope`, `no_organization` | 403 |
| `NotFoundError` | `not_found` | 404 |
| `IdempotencyError` (`inProgress`, `transaction`) | `idempotency_conflict`, `idempotency_in_progress` | 409 |
| `RefusedError` (`reason`, `remedy`, `callerCanClose`) | `refused` | 422 |
| `RateLimitError` (`retryAfter`) | `rate_limited` | 429 |
| `TaxIdUnverifiedError` (`source`) | `tax_id_unverified` | 503 |
| `ServiceUnavailableError` | `source_unavailable`, `service_misconfigured` | 503 |
| `ApiError` | `api_error`, anything else ≥ 500 | 500 |
| `ConnectionError` | `connection_error` (no response) | — |

An unknown future `type` maps by status and keeps its `type`.

A **refusal** names the one fact that would answer it. When `callerCanClose` is `true`,
send what `param`/`remedy` ask for; when `false`, the gap is on the Cbox Tax side.

```ts
try {
  await tax.calculations.create(basket);
} catch (error) {
  if (error instanceof RefusedError && error.callerCanClose) {
    askTheCustomerFor(error.param);
  } else {
    throw error;
  }
}
```

Successful responses carry `requestId` and `lastResponse` (status, headers,
idempotency key, `idempotentReplayed`) as non-enumerable properties.

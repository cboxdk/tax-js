# Changelog

All notable changes to `@cboxdk/tax-js` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-07

### Added

- The `Charge` type, `charges` on a calculation line and on the calculation, and the calculation's `payable`:
  deposits (Danish pant, German Pfand), carrier-bag and single-use plastic levies charged beside
  the price, with the VAT inside each (`included_tax`). Absent on calculations made before
  2026-12-07, so they are optional.

## [0.1.0] - 2026-11-26

### Changed

- The API's ids for products, webhook endpoints, events, imports, reversals, monitoring measurements and audit
  events carry Tax's own prefixes since 2026-11-26 (`txprd_`, `txwhe_`, `txevt_`, `tximp_`, `txrev_`, `txmon_`,
  `txaud_`). The client passes ids through unchanged, so no code changes; ids stored with the old prefix still work
  until 2027-01-15. Rewrite them by putting `tx` in front.

### Added

- `registerLicence.retrieve()`, `.reports()` and `.report()` read licence standing, list reports,
  and submit or correct a monthly seller report.
- `lookups.facts()` and `lookups.coverage()`: the facts a calculation can state, and what
  a calculation can answer per US state and for the margin scheme and the small-business
  exemption.
- Types for the margin scheme (`margin_scheme` on a line, the `margin_scheme` treatment,
  `tax_shown_on_invoice`), the `small_business` registration scheme and the `eu_sme`
  monitoring regime.

- A calculation line's `net` and `tax` are `string | null`: null for a margin sale under
  the per-period method, which has no VAT figure of its own.
- `CboxTax` client covering every operation of the Cbox Tax API `2026-09-23`: calculations
  (incl. finalize), transactions (incl. by-reference and reversals), sellers, registrations,
  customers, products, tax-id validation, webhook endpoints, events, audit events, imports
  (multipart upload), reports, monitoring, categories, health and the OpenAPI document.
- Types generated from the OpenAPI document by `scripts/generate.mjs`; `npm run check-spec`
  fails when they are stale.
- Automatic `Idempotency-Key` (UUID v4) on POST/PATCH/DELETE; retries with exponential
  backoff and jitter for network errors, `429` (honouring `Retry-After`),
  `409 idempotency_in_progress` and `5xx`.
- Typed errors for every `error.type`, with `requestId`; `requestId` and `lastResponse` on
  every response.
- Cursor pagination: `list()` is awaitable and async-iterable.
- `verifyWebhook()` for `X-Cbox-Signature` (HMAC-SHA256, 300 s tolerance, secret rotation).
